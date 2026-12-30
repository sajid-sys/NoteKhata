# FEC CSE 13

Faridpur Engineering College site and Notes portal. Laravel 13 (PHP) serves the
pages and `/api`; React 19 screens in `resources/js` are bundled by Vite.
README.md has the setup, settings and folder guide.

- After changing anything in `resources/` or a `VITE_*` value, run
  `npm run build`, or keep `npm run dev` running next to `php artisan serve`.
- Before finishing, run `php artisan test` and `npm run typecheck`.
- Documents stay in Google Drive. The database holds only their details and
  Drive ids; do not add file uploads to it.
- `app/Support/Actor.php` decides who may add, edit and delete, by role
  (student, cr, teacher, admin; saved in `members`),
  and which semesters' folders and notes a student may read. Loads of folders and files in the screens must go through
  `fetchWithAuth`, or the `canManage` flags come back false for everyone.
- `app/Models/Report.php` decides who sees and closes reports about notes.
  `SPRINTS.md` has the agreed rules and what is still to be built; keep its
  checkboxes up to date.
- `app/Support/Notify.php` decides who gets which notification. Notices must not
  name the person who sent a report.
- PATCH and DELETE take the record id in the JSON body, not the URL.
- `next/link`, `next/image` and `next/navigation` are small stand-ins in
  `resources/js/next`. This is not a Next.js app.
- Never commit `.env` or `database/database.sqlite`. The GitHub repository is
  public.
