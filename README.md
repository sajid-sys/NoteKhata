This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Configuration

Copy `.env.example` to `.env.local` and fill in the values.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string. **Required in production.** |
| `NEXT_PUBLIC_FIREBASE_*` | Firebase web config used for client sign-in. Without it the portal is read-only (browsing still works, sign-in is hidden). |
| `ADMIN_EMAILS` / `ADMIN_UIDS` | Comma-separated list of administrators. Admins can edit or delete shared folders, seeded notes, and syllabus records. |
| `ENABLE_DEV_AUTH` | Development only. Enables `dev:<uid>:<email>` bearer tokens for local API testing. |

### Persistence modes

* **MongoDB** (when `MONGODB_URI` is set) — the only mode suitable for
  production, several instances, or serverless hosts.
* **Local JSON** (development only, no `MONGODB_URI`) — writes `.data/*.json`
  through a per-file mutex. It is intentionally disabled in production, where
  a missing database now fails closed instead of silently writing to an
  ephemeral filesystem.

## Folder hierarchy

```
Root (parentId = null)
├── Folder "DSA"            parentId = null
│   ├── Folder "Week 1"     parentId = <DSA id>
│   └── Note "Sorting..."   folderId = <DSA id>
├── Folder "Trees"          parentId = null
│   └── Note "AVL..."       folderId = <Trees id>
└── Note "Unfiled"          folderId = null
```

* Folders are a tree linked by `parentId`; `parentId: null` means the folder is
  at the root of the browser.
* A note (`DocFile`) lives in exactly one folder via `folderId`; `folderId: null`
  means it is unfiled and shown at the root.
* `GET /api/folders?parentId=X` lists the child folders of `X`;
  `GET /api/files?folderId=X` lists the notes inside `X`. Breadcrumbs are
  produced by walking `parentId` up to the root.
* Folder names are unique (case-insensitive) per `(name, year, department,
  parent)`. Renaming and moving apply the same rule, and a move that would
  create a cycle is rejected with `409`.
* Deleting a folder is recursive: all descendant folders and every note inside
  them are removed in the same operation.
* `filesCount` is derived from the actual number of notes in the folder, so it
  cannot drift or go negative.

### Ownership

* `ownerId: null` — shared/system content (seeded data). Any signed-in user can
  read it and add notes to it; only an administrator may rename, move, or
  delete it.
* `ownerId: <firebase uid>` — private content. Only that user (or an
  administrator) may edit, move, or delete it.
* Reads stay public: this is a shared study-notes portal. The API no longer
  exposes `ownerId`; it returns `canManage` / `canContribute` flags instead.
