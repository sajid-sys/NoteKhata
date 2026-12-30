# NoteKhata sprints

The agreed plan for roles, reports and notifications. Tick items off as they
are finished. The rules under each sprint were decided already, so follow them
or change them here first.

| Sprint | Status |
| --- | --- |
| 1. Roles and permissions | Built, final check with real accounts left |
| 2. Reports | Built, final check with real accounts left |
| 3. Notifications in the site | Built, final check with real accounts left |
| 4. Pop-ups on phones and computers | Not started |
| 5. Trial and launch | Not started |

## Sprint 1: Roles and permissions

The current rules are in the Roles table in `README.md`.

- [x] Student, CR, Teacher and Admin roles, given on the Users page
- [x] Only CRs, Teachers and Admins add notes; a CR only in their own semester
- [x] Note history, with a way to put an old link back
- [x] Students and CRs open their own semester and earlier ones only
- [x] Extra CR permissions: full access to their semester, changing student semesters
- [ ] Sign in with one real account per role and check what each can and cannot do
- [ ] Give every folder a course; folders without one are visible to Teachers and Admins only
- [ ] Decide whether an admin should approve the semester a new student picks

## Sprint 2: Reports

A student reports a note, the CR of that semester checks it, and passes it to
an admin when needed.

- [x] Report button on every note, with a reason and a message
- [x] The report goes to the CRs of the note's semester
- [x] Teachers can open and handle any report
- [x] A report is resolved, rejected with a reason, or verified and forwarded to the admins
- [x] Reminder for the CR after 2 days, shown on the report (the alert is in Sprint 3)
- [x] After 3 days without an answer it goes straight to the top admin, marked "Not answered by CR"
- [x] A semester without a CR: straight to the top admin
- [x] "My reports", where students follow what happened
- [x] Limits against spam

Rules:

- Only resolving, rejecting or forwarding counts as an answer. Opening it does not.
- An unanswered report goes to the top admin, not to Teachers.
- Only the top admin closes a report about their own note. Others can forward it.
- The uploader of the note is not told who reported it.
- Admins see only reports that were forwarded, with the full history. Those nobody
  answered, or without a CR, are for the top admin alone.
- One open report per person for each note, and 5 reports a day.

Left:

- [ ] Try the whole path with real accounts: report, reject, forward, resolve

## Sprint 3: Notifications in the site

- [x] Bell with an unread count, and a list of notifications
- [x] Students of a semester: a CR or Teacher added a note (not for edits)
- [x] Reporter: the status of their report changed
- [x] CR: new report, the 2-day reminder, and a Teacher edited their note
- [x] Teacher: a note they uploaded was reported
- [x] Admins: a report was forwarded
- [x] Top admin: a CR did not answer, or the semester has no CR
- [x] Scheduled task for the 2-day and 3-day steps

Rules:

- Nobody is told about their own actions.
- No notification names the person who sent a report.
- Notes added by an admin are not announced.
- Notifications are removed after 90 days.

Left:

- [ ] Add the cron job on the live host (see Going live in `README.md`)
- [ ] Check with real accounts that each role gets the right notifications

## Sprint 4: Pop-ups on phones and computers

- [ ] Web Push, so notifications show while the site is closed
- [ ] Send in the background, so adding a note stays fast
- [ ] Ask for permission only after the person turns it on
- [ ] Tapping a notification opens the note or report
- [ ] On and off settings for each kind
- [ ] Installable app (manifest, icons, service worker)
- [ ] Check in Chrome, Edge, Firefox, Brave and Safari

Needs HTTPS. iPhones need iOS 16.4 or later, with the site added to the Home Screen.

## Sprint 5: Trial and launch

- [ ] Trial with one semester, and fix what it finds
- [ ] Security check
- [ ] Automatic database backup, and one test restore
- [ ] Replace the sample calendar and contact details with real ones
- [ ] Email sending (SMTP) and live addresses set up in Supabase
- [ ] Short guides for students, CRs and Teachers
- [ ] Launch
