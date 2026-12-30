# FEC CSE 13

The Faridpur Engineering College site and Notes portal, moved from Next.js to
Laravel 13. PHP handles the routes, API, sign-in checks, database and security
headers. The screens are the same React components as before, bundled by Vite.

## Run it

Needs PHP 8.3+ (with `pdo_sqlite` or `pdo_mysql`), [Composer](https://getcomposer.org)
and Node 20.19+ or 22.12+.

```bash
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate
npm install
npm run build
php artisan serve
```

Then open http://localhost:8000. While editing the screens, run `npm run dev`
next to `php artisan serve` for live reload.

`php artisan fec:import <path to .data>` copies the folders, notes, courses and
semesters of the Next.js app into an empty database. Ids and dates are kept, so
existing links still work.

## Where the notes are stored

The documents are **not** in the database. They stay in Google Drive. The
database holds only the title, subject, folder and Drive file id of each note,
and the portal builds the link `https://drive.google.com/file/d/<id>/view`.

To add a note: upload the file to Drive, set sharing to "Anyone with the link",
then paste the link under **Contribute Notes**. Deleting a note in the portal
does not delete the file in Drive.

## Settings (`.env`)

| Variable | Purpose |
| --- | --- |
| `DB_*` | SQLite by default. Set `DB_CONNECTION=mysql` and the rest for MySQL. |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and publishable key (`sb_publishable_...`), used for sign-in only. Never the secret key. Without them the portal is read-only. Rebuild after a change. |
| `ADMIN_EMAILS`, `ADMIN_UIDS` | Comma-separated top admins. An email counts only once it is confirmed in Supabase, so keep **Confirm email** on there. |
| `ENABLE_DEV_AUTH` | `1` accepts `dev:<uid>:<email>` tokens when `APP_ENV` is `local` or `testing`, and turns on the demo accounts. |

## Roles

Everyone who signs in starts as a student. Admins change roles at `/notes/users`;
only a top admin (from `.env`) can add or remove other admins, or give a CR full
access.

| | Student | CR | Teacher | Admin |
| --- | --- | --- | --- | --- |
| Open notes | own semester and earlier | own semester and earlier | all | all |
| Add notes | no | own semester | any semester | yes |
| Edit notes | no | own | own and any CR's | yes |
| Delete notes; manage folders | no | with full access, own semester | no | yes |
| Change the semester of students | no | if an admin allows it | no | yes |
| Manage courses and users | no | no | no | yes |
| Handle reports about notes | no | own semester | all | forwarded ones |

A CR with full access also edits every note in their semester. It ends at once
when the top admin takes it back, or when their role or semester changes.

Everyone has a profile at `/notes/profile` with their name, role, department,
session and semester. They can change the name, department and session themselves.

## Reports

Anyone but an admin can report a problem with a note they can open. The report
goes to the CRs of the note's semester, at `/notes/reports`. They or a teacher
resolve it, reject it with a reason, or forward it to the admins.

- After 2 days without an answer the CR sees a reminder. After 3 days the report
  goes to the top admin, marked "Not answered by CR". So does a report about a
  note without a CR. Other admins do not see those.
- Nobody but the top admin closes a report about their own note, and the
  uploader is not told who sent it.
- One open report per person for each note, and 5 reports a day.

`SPRINTS.md` has the plan for what comes next.

## Notifications

The bell in the top bar lists what someone was told, and checks for more every
minute while the page is in view. They are kept for 90 days.

| Who | Is told when |
| --- | --- |
| Students of the semester | a CR or teacher adds a note (not for edits) |
| CRs of the semester | a note is reported, and again after 2 days without an answer |
| CR | their note is reported, or a teacher edits it |
| Teacher | their note is reported |
| Admins | a report is forwarded |
| Top admin | a CR did not answer in 3 days, or the note has no CR |
| Who sent the report | it is forwarded, resolved, rejected or not answered |

## Demo accounts

With `ENABLE_DEV_AUTH=1` and no Supabase key, the sign-in form accepts the
accounts in `config/demo.php`: an admin, a CR, a teacher and two students. Registration
stays off. They stop working once Supabase is set up or `APP_ENV=production`.

## Supabase

Supabase handles accounts and passwords only; notes stay in this site's own
database. In the Supabase dashboard, under Authentication:

- **URL Configuration**: set the Site URL to the live address, and add
  `<address>/notes` for the live site and for `http://localhost:8000` to the
  redirect URLs.
- **Sign In / Providers > Email**: keep **Confirm email** on.
- **Emails > Templates > Confirm signup**: the email must contain
  `{{ .Token }}`, the code people type in to confirm their address.
- **Emails > SMTP Settings**: add an SMTP service. The built-in one only sends
  a few emails, to members of the Supabase project.

## Going live

Point the web server at `public/`, never at the project folder. Set
`APP_ENV=production` and `APP_DEBUG=false`, then:

```bash
composer install --no-dev --optimize-autoloader
npm ci && npm run build
php artisan migrate --force
php artisan optimize
```

Add one cron job, so reminders are sent on time and old notifications are
removed:

```
* * * * * cd /path/to/site && php artisan schedule:run >> /dev/null 2>&1
```

Without it the 2-day and 3-day steps still happen, but only once someone signed
in has the portal open.

Hosting without Node works too: run `npm run build` on your PC and upload
`public/build` and `bootstrap/ssr`. The site must use HTTPS.

## Where things are

| Path | Contents |
| --- | --- |
| `routes/`, `app/Http/Controllers/` | Pages and the `/api` endpoints |
| `app/Support/Input.php` | Validation rules and error messages |
| `app/Support/Actor.php` | Who may add, edit and delete what |
| `app/Models/Report.php` | Who handles which reports, and the deadlines |
| `app/Support/Notify.php` | Who is told about what |
| `app/Support/SupabaseAuth.php` | Sign-in token checks |
| `resources/js/pages/` | The React screens |
| `resources/js/next/` | Small stand-ins for `next/link`, `next/image` and `next/navigation` |

Run the tests with `php artisan test`.

The old Next.js app is in the git history: `git show a49a6ab`.
