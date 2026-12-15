# If the database is lost — backup and restore

Plan 5.5. A backup only counts once it has been restored. This page is the
drill, and the same steps are used in a real loss.

**Last drill:** none yet. Fill in the table at the end after each one.

## What is backed up

| What | Where the backup is |
|---|---|
| Customers' books (the database, logins included) | Supabase → Database → Backups. What you get depends on the plan: check it in step 1 |
| Uploaded files (logos, product pictures, attachments, employee documents) | **Not in a database backup.** Supabase backs up only the list of files |
| The app and the database structure | GitHub |
| Keys and settings (Vercel variables, Razorpay, Google sign-in) | Nowhere by itself: keep a copy in a password manager |

## The drill (about once every three months)

Never restore over production for a drill. Use a new, empty project.

1. Supabase → your project → **Database → Backups**. Write down how old the newest
   backup is and how many days are kept. If the page offers no backups, stop:
   the plan does not include them, and that is the first thing to fix.
2. Paste `scripts/restore-check.sql` into the **SQL Editor** of production. Set the
   cut-off date in it to a time *before* that backup. Run it and save the result.
   It only reads.
3. On the Backups page choose **Restore to a new project** and pick that backup.
   Note the time you start and the time it is ready.
4. Run the same `scripts/restore-check.sql`, same cut-off, in the **new** project.
   Every row must equal step 2. Debits must equal credits.
5. Run `supabase/security-check.sql` in the new project: every row `pass = t`.
6. Fill in the table below, then delete the new project (check its name twice:
   this cannot be undone).

Do not point the website at the copy during a drill.

## In a real loss

1. Stop new entries: Vercel → the project → pause it, so nobody types into a
   broken system.
2. Restore the newest good backup to a **new** project (steps 3 to 5 above). Keep the
   damaged one untouched until everything is checked.
3. A new project has a new address and new keys. Set them in Vercel
   (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`) and redeploy. In Supabase → Auth set the Site URL,
   the redirect addresses and Google sign-in again.
4. Run `npm run db:status` and apply any migration it lists.
5. The Android app has the old address built in: it needs a new release.
6. Tell customers from what time entries must be typed again: everything after the
   backup is lost.

## Results

| Date | Backup age | Time to restore | All rows equal | Done by |
|---|---|---|---|---|
| | | | | |
