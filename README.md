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
| `VITE_FIREBASE_*` | Firebase web config, the same values as `NEXT_PUBLIC_FIREBASE_*`. Without it the portal is read-only. Rebuild after a change. |
| `ADMIN_EMAILS`, `ADMIN_UIDS` | Comma-separated administrators. |
| `ENABLE_DEV_AUTH` | `1` accepts `dev:<uid>:<email>` tokens when `APP_ENV` is `local` or `testing`, and turns on the demo accounts. |

## Demo accounts

With `ENABLE_DEV_AUTH=1` and no Firebase keys, the sign-in form accepts the
accounts in `config/demo.php`: one administrator and two students. Registration
stays off. They stop working once Firebase is set up or `APP_ENV=production`.

## Going live

Point the web server at `public/`, never at the project folder. Set
`APP_ENV=production` and `APP_DEBUG=false`, then:

```bash
composer install --no-dev --optimize-autoloader
npm ci && npm run build
php artisan migrate --force
php artisan optimize
```

Hosting without Node works too: run `npm run build` on your PC and upload
`public/build` and `bootstrap/ssr`. The site must use HTTPS.

## Where things are

| Path | Contents |
| --- | --- |
| `routes/`, `app/Http/Controllers/` | Pages and the `/api` endpoints |
| `app/Support/Input.php` | Validation rules and error messages |
| `app/Support/Actor.php` | Who may add, edit and delete what |
| `app/Support/FirebaseAuth.php` | Sign-in token checks |
| `resources/js/pages/` | The React screens |
| `resources/js/next/` | Small stand-ins for `next/link`, `next/image` and `next/navigation` |

Run the tests with `php artisan test`.

The old Next.js app is in the git history: `git show a49a6ab`.
