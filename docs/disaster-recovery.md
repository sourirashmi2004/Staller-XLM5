# Disaster Recovery — Database Backups

This repository provides a backup script and a manual recovery procedure.
It does not schedule backups or alert on missed runs. Configure a scheduler
and monitor the last successful upload before relying on this procedure.

- **Script:** [`scripts/backup.sh`](../scripts/backup.sh)
- **Destination:** `s3://$S3_BUCKET/backups/YYYY/MM/trustlend-<timestamp>.dump.enc`
- **Encryption:** AES-256-CBC (PBKDF2, 600k iterations) applied **before** upload
- **Retention:** 30 days by default (`BACKUP_RETENTION_DAYS`)

---

## 1. What the script does

1. **Dump** — `pg_dump --format=custom --no-owner --no-privileges`, a full dump of
   schema *and* data.
2. **Verify** — rejects a dump below `BACKUP_MIN_BYTES`, then runs
   `pg_restore --list` to confirm the archive is well-formed.
3. **Encrypt** — AES-256-CBC with PBKDF2. The passphrase is passed via the
   environment, never as a command-line argument.
4. **Verify again** — decrypts the artifact and compares its SHA-256 against the
   original dump, so a wrong or rotated key is caught on backup night rather
   than during an outage.
5. **Upload** — `aws s3 cp --sse AES256`, then `head-object` to confirm the
   stored object's size matches what was sent.
6. **Prune** — deletes backups older than the retention window.

The plaintext dump only ever exists inside a `mktemp -d` directory that is
removed by an `EXIT` trap, on success or failure.

Configure your scheduler to alert on nonzero exit codes and missed runs.

---

## 2. One-time setup

### Backup runner environment

| Secret | Value |
|---|---|
| `DATABASE_URL` | Direct Postgres connection string (**port 5432**, not the pooler) |
| `BACKUP_ENCRYPTION_KEY` | Long random passphrase — also store it in the team password manager |
| `S3_BUCKET` | Destination bucket name, no `s3://` prefix |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Credentials for a backup-only IAM user |

Configure the AWS region for your runner. Optional script variables include
`BACKUP_RETENTION_DAYS` and `BACKUP_EXCLUDE_SCHEMAS`.

> ⚠️ **`BACKUP_ENCRYPTION_KEY` is not recoverable.** Lose it and every backup
> becomes permanently unreadable. Rotating it does not re-encrypt existing
> objects, so keep the old key for as long as you keep dumps encrypted with it.

### Bucket

Put the bucket in a **different AWS account, or at minimum a different region**,
from the database — a backup that shares a failure domain with production is not
an off-site backup.

```bash
aws s3api create-bucket --bucket trustlend-backups --region us-east-1
aws s3api put-bucket-versioning --bucket trustlend-backups \
  --versioning-configuration Status=Enabled
aws s3api put-public-access-block --bucket trustlend-backups \
  --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"
```

A lifecycle policy is more robust than the script's prune, because it keeps
working even if the job stops running:

```bash
aws s3api put-bucket-lifecycle-configuration --bucket trustlend-backups \
  --lifecycle-configuration '{
    "Rules": [{
      "ID": "expire-old-backups",
      "Filter": {"Prefix": "backups/"},
      "Status": "Enabled",
      "Expiration": {"Days": 30}
    }]
  }'
```

### IAM

The backup user needs only these actions on the backup prefix:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::trustlend-backups/backups/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::trustlend-backups"
    }
  ]
}
```

Prefer GitHub's OIDC provider over long-lived access keys if you can — it
removes the static credentials from repository secrets entirely.

---

## 3. Restore

### 3.1 Fetch and decrypt

```bash
# List available backups, newest last
aws s3 ls s3://$S3_BUCKET/backups/ --recursive

# Download the one you want
aws s3 cp s3://$S3_BUCKET/backups/2026/08/trustlend-20260828T000000Z.dump.enc .

# Decrypt (prompts for the passphrase; must match the key used that night)
BACKUP_ENCRYPTION_KEY='...' openssl enc -d -aes-256-cbc \
  -pbkdf2 -iter 600000 -md sha512 \
  -in trustlend-20260828T000000Z.dump.enc \
  -out restore.dump \
  -pass env:BACKUP_ENCRYPTION_KEY

# Confirm the archive is intact before touching any database
pg_restore --list restore.dump | head
```

### 3.2 Restore into a database

**Always restore into a scratch database first** and inspect it. Never point a
restore at production until you have confirmed the contents.

```bash
createdb trustlend_restore
pg_restore --dbname="postgresql://.../trustlend_restore" \
  --no-owner --no-privileges --jobs=4 restore.dump
```

To restore over an existing database, add `--clean --if-exists`. This **drops
objects before recreating them** — take a fresh dump of the current state first.

```bash
pg_restore --dbname="$DATABASE_URL" \
  --clean --if-exists --no-owner --no-privileges restore.dump
```

Restoring a single table:

```bash
pg_restore --dbname="$DATABASE_URL" --data-only --table=loans restore.dump
```

### 3.3 Neon notes

- Dumps are taken with `--no-owner --no-privileges` so they restore into a
  project whose roles differ from production — which is the normal case when
  restoring into a fresh project.
- Use the **direct** (non-pooler) Neon host for `pg_dump`/`pg_restore`; set it as
  `BACKUP_DATABASE_URL` when the app's `DATABASE_URL` is the pooled one.
- Restore only the application schema into a new project
  (`pg_restore --schema=public …`); Neon provisions its own system schemas.
- The schema, triggers and SQL functions are also reproducible from source with
  `npm run db:migrate` against an empty database — a restore only needs to
  bring back the *data* if the migrations have already been applied.

---

## 4. Testing

Run the whole pipeline without writing to S3:

```bash
BACKUP_DRY_RUN=1 bash scripts/backup.sh
```

This dumps, verifies, encrypts and verifies the decryption round-trip, then
stops before the upload. The script still checks that `S3_BUCKET` is set.

Automated coverage for the script's safety properties (missing config is
rejected, empty and corrupt dumps are refused, no plaintext survives) lives in
[`__tests__/scripts/backup-script.test.ts`](../__tests__/scripts/backup-script.test.ts).

### Quarterly restore drill

Automated checks prove the *artifact* is well-formed; they cannot prove the
database is recoverable. Once a quarter, restore the latest backup into a
scratch database and confirm row counts on the core tables:

```sql
SELECT 'profiles' t, count(*) FROM profiles
UNION ALL SELECT 'loans', count(*) FROM loans;
```

Record the date and result in the PR or an issue. **An untested backup is a
hypothesis, not a backup.**

---

## 5. Known limitations

- **Recovery depends on actual backup frequency.** A daily schedule only meets
  a 24-hour recovery target if every run finishes and the resulting dumps
  can be restored. Verify that the newest recoverable copy meets your target.
- **Restores are manual.** There is deliberately no automated restore path — an
  automated process that can overwrite production is a bigger risk than the
  minutes it saves.
