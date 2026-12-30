/**
 * Security regression probe for the Notes portal.
 *
 * Requires a dev server started with dev auth enabled:
 *   ENABLE_DEV_AUTH=1 ADMIN_EMAILS=admin@example.com npm run dev -- --port 3007
 *   node scripts/security-probe.mjs
 *
 * Run it against a scratch copy of .data (it creates and deletes folders) and
 * restore the data directory afterwards.
 */
const BASE = process.env.PROBE_BASE_URL ?? "http://localhost:3007";
const A = "dev:user-a:user-a@test.local";
const B = "dev:user-b:user-b@test.local";
const ADMIN = "dev:admin-uid:admin@example.com";
const ANON = null;

let pass = 0;
let fail = 0;
const failures = [];

function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`FAIL ${name} ${extra}`);
  }
}

async function api(path, { method = "GET", token = ANON, body, rawBody, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined || rawBody !== undefined) h["content-type"] = "application/json";
  if (token) h.authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json, headers: res.headers };
}

function forgedToken(payload) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.definitely-not-valid`;
}

const stamp = Date.now().toString(36);
const createdFolderIds = [];

async function createFolder(token, overrides = {}) {
  const res = await api("/api/folders", {
    method: "POST",
    token,
    body: {
      name: `T-${stamp}-${Math.random().toString(36).slice(2, 8)}`,
      department: "CSE",
      year: "2nd Year",
      color: "blue",
      ...overrides,
    },
  });
  if (res.json?.data?.id) createdFolderIds.push({ id: res.json.data.id, token });
  return res;
}

console.log("=== 1. Auth: forged / expired tokens are rejected ===");
{
  const forged = await api("/api/folders", {
    method: "POST",
    token: forgedToken({ sub: "attacker", exp: 9999999999 }),
    body: { name: `FORGED-${stamp}`, department: "CSE", year: "2nd Year", color: "blue" },
  });
  check("forged unsigned token rejected (401)", forged.status === 401, `got ${forged.status}`);

  const expired = await api("/api/folders", {
    method: "POST",
    token: forgedToken({ sub: "attacker", exp: 1000000000 }),
    body: { name: `EXPIRED-${stamp}`, department: "CSE", year: "2nd Year", color: "blue" },
  });
  check("expired forged token rejected (401)", expired.status === 401, `got ${expired.status}`);
}

console.log("=== 2. Public reads do not leak owner UIDs ===");
{
  const res = await api("/api/folders?parentId=null");
  check("anonymous GET /api/folders 200", res.status === 200);
  check("no ownerId in public folder payload", res.json?.data?.every((f) => !("ownerId" in f)));
  check(
    "anonymous folders have canManage=false",
    res.json?.data?.every((f) => f.canManage === false)
  );
  const files = await api("/api/files?folderId=null");
  check("no ownerId in public file payload", files.json?.data?.every((f) => !("ownerId" in f)));
}

console.log("=== 3. Cross-tenant writes are blocked ===");
{
  const aFolder = await createFolder(A);
  check("A creates folder", aFolder.status === 201, JSON.stringify(aFolder.json));
  const id = aFolder.json?.data?.id;

  const bRename = await api("/api/folders", {
    method: "PATCH",
    token: B,
    body: { id, name: `STOLEN-${stamp}` },
  });
  check("B cannot rename A's folder (403)", bRename.status === 403, `got ${bRename.status}`);

  const bDelete = await api("/api/folders", { method: "DELETE", token: B, body: { id } });
  check("B cannot delete A's folder (403)", bDelete.status === 403, `got ${bDelete.status}`);

  const bNest = await createFolder(B, { name: `B-INTRUDER-${stamp}`, parentId: id });
  check("B cannot nest inside A's folder (403)", bNest.status === 403, `got ${bNest.status}`);

  const bEditSeed = await api("/api/folders", {
    method: "PATCH",
    token: B,
    body: { id: "f-dsa", name: `HACK-${stamp}` },
  });
  check("normal user cannot rename public/legacy folder (403)", bEditSeed.status === 403, `got ${bEditSeed.status}`);

  const aRename = await api("/api/folders", {
    method: "PATCH",
    token: A,
    body: { id, name: `RENAMED-${stamp}` },
  });
  check("A can rename own folder (200)", aRename.status === 200, `got ${aRename.status}`);
}

console.log("=== 4. Files: ownership + folder linkage + spoofing ===");
{
  const aFolder = await createFolder(A);
  const folderId = aFolder.json?.data?.id;
  const subject = `SUBJ-${stamp}`;

  const created = await api("/api/files", {
    method: "POST",
    token: A,
    body: {
      title: `FILE-${stamp}`,
      subject,
      department: "CSE",
      year: "2nd Year",
      type: "Notes",
      uploadedBy: "Prof. Fake Name",
      driveId: "drive-123",
      color: "blue",
      size: "1 MB",
      folderId,
    },
  });
  check("A creates note in folder", created.status === 201, JSON.stringify(created.json));
  const fileId = created.json?.data?.id;
  check("uploadedBy derived server-side", created.json?.data?.uploadedBy === "user-a", created.json?.data?.uploadedBy);
  check("note linked to folder", created.json?.data?.folderId === folderId);

  const bEdit = await api("/api/files", {
    method: "PATCH",
    token: B,
    body: { id: fileId, title: "OWNED-BY-B" },
  });
  check("B cannot edit A's note (403)", bEdit.status === 403, `got ${bEdit.status}`);

  const bDelete = await api("/api/files", { method: "DELETE", token: B, body: { id: fileId } });
  check("B cannot delete A's note (403)", bDelete.status === 403, `got ${bDelete.status}`);

  const folders = await api(`/api/folders?search=${encodeURIComponent(`RENAMED-${stamp}`)}`);
  void folders;

  const autoSubject = `AUTO-${stamp}`;
  const auto = await api("/api/files", {
    method: "POST",
    token: A,
    body: {
      title: `AUTO-FILE-${stamp}`,
      subject: autoSubject,
      department: "CSE",
      year: "2nd Year",
      type: "Notes",
      uploadedBy: "spoof",
      driveId: "drive-auto",
      color: "blue",
    },
  });
  check("note without folderId is accepted", auto.status === 201, JSON.stringify(auto.json));
  check("auto-created folder id is assigned to the note", Boolean(auto.json?.data?.folderId));
  if (auto.json?.data?.folderId) {
    const inFolder = await api(`/api/files?folderId=${auto.json.data.folderId}`);
    check("auto note appears inside its folder", inFolder.json?.data?.some((f) => f.id === auto.json.data.id));
  }
  const autoFolders = await api(`/api/folders?search=${encodeURIComponent(autoSubject)}`);
  const autoFolder = autoFolders.json?.data?.find((f) => f.name === autoSubject);
  check("auto folder filesCount is 1", autoFolder?.filesCount === 1, String(autoFolder?.filesCount));
}

console.log("=== 5. Catalog writes require auth; overwrite needs admin ===");
{
  const code = `TST-${stamp}`;
  const course = { code, title: `Course ${stamp}`, department: "CSE", creditHours: 3, semesterLabel: "1st Year 1st Semester" };

  const anonCourse = await api("/api/courses", { method: "POST", token: ANON, body: course });
  check("anonymous POST /api/courses 401", anonCourse.status === 401, `got ${anonCourse.status}`);

  const userCourse = await api("/api/courses", { method: "POST", token: A, body: course });
  check("signed-in user can create a course (201)", userCourse.status === 201, `got ${userCourse.status}`);

  const overwrite = await api("/api/courses", {
    method: "POST",
    token: B,
    body: { ...course, department: "EEE", creditHours: 0 },
  });
  check("non-admin cannot overwrite existing course (403)", overwrite.status === 403, `got ${overwrite.status}`);

  const adminOverwrite = await api("/api/courses", {
    method: "POST",
    token: ADMIN,
    body: { ...course, department: "EEE", creditHours: 4 },
  });
  check("admin can update the course (200)", adminOverwrite.status === 200, `got ${adminOverwrite.status}`);
  check("admin update applied", adminOverwrite.json?.data?.creditHours === 4);
  check("course exposes no ownerId", !("ownerId" in (adminOverwrite.json?.data ?? {})));

  const delAnon = await api("/api/courses", { method: "DELETE", token: ANON, body: { id: adminOverwrite.json?.data?.id ?? adminOverwrite.json?.data?._id } });
  check("anonymous DELETE course 401", delAnon.status === 401, `got ${delAnon.status}`);
  const delUser = await api("/api/courses", { method: "DELETE", token: A, body: { id: adminOverwrite.json?.data?.id ?? adminOverwrite.json?.data?._id } });
  check("non-admin DELETE course 403", delUser.status === 403, `got ${delUser.status}`);
  const delAdmin = await api("/api/courses", { method: "DELETE", token: ADMIN, body: { id: adminOverwrite.json?.data?.id ?? adminOverwrite.json?.data?._id } });
  check("admin DELETE course 200", delAdmin.status === 200, `got ${delAdmin.status}`);

  const semLabel = `Sem ${stamp}`;
  const sem = { label: semLabel, year: "2nd Year", semNumber: 3 };
  const anonSem = await api("/api/semesters", { method: "POST", token: ANON, body: sem });
  check("anonymous POST /api/semesters 401", anonSem.status === 401, `got ${anonSem.status}`);
  const userSem = await api("/api/semesters", { method: "POST", token: A, body: sem });
  check("signed-in user can create semester (201)", userSem.status === 201, `got ${userSem.status}`);
  const semOverwrite = await api("/api/semesters", {
    method: "POST",
    token: B,
    body: { ...sem, year: "4th Year", semNumber: 8 },
  });
  check("non-admin cannot overwrite semester (403)", semOverwrite.status === 403, `got ${semOverwrite.status}`);

  const semInvalid = await api("/api/semesters", {
    method: "POST",
    token: A,
    body: { label: `Bad ${stamp}`, year: "5th Year", semNumber: 42 },
  });
  check("invalid semester rejected (400)", semInvalid.status === 400, `got ${semInvalid.status}`);

  const delSem = await api("/api/semesters", { method: "DELETE", token: ADMIN, body: { id: userSem.json?.data?.id ?? userSem.json?.data?._id } });
  check("admin DELETE semester 200", delSem.status === 200, `got ${delSem.status}`);
}

console.log("=== 6. Validation / hierarchy ===");
{
  const longName = await createFolder(A, { name: "X".repeat(20000) });
  check("20k-char folder name rejected (400)", longName.status === 400, `got ${longName.status}`);

  const badDept = await createFolder(A, { department: "HACKED" });
  check("invalid department rejected (400)", badDept.status === 400, `got ${badDept.status}`);

  const traversalParent = await createFolder(A, { parentId: "../../etc" });
  check("malicious parentId rejected (400)", traversalParent.status === 400, `got ${traversalParent.status}`);

  const missingParent = await createFolder(A, { parentId: "000000000000000000000000" });
  check("nonexistent parent rejected (400)", missingParent.status === 400, `got ${missingParent.status}`);

  const traversalFile = await api("/api/files", {
    method: "POST",
    token: A,
    body: {
      title: `TRAV-${stamp}`,
      subject: "TRAV",
      department: "CSE",
      year: "2nd Year",
      type: "Notes",
      uploadedBy: "x",
      driveId: "d",
      color: "blue",
      folderId: "../../etc/passwd",
    },
  });
  check("malicious folderId rejected (400)", traversalFile.status === 400, `got ${traversalFile.status}`);

  const parent = await createFolder(A);
  const child = await createFolder(A, { parentId: parent.json.data.id });
  check("nested folder created (201)", child.status === 201, JSON.stringify(child.json));

  const cycle = await api("/api/folders", {
    method: "PATCH",
    token: A,
    body: { id: parent.json.data.id, parentId: child.json.data.id },
  });
  check("cycle rejected (409)", cycle.status === 409, `got ${cycle.status}`);

  const p1 = await createFolder(A);
  const p2 = await createFolder(A);
  const dup = await api("/api/folders", {
    method: "PATCH",
    token: A,
    body: { id: p2.json.data.id, name: p1.json.data.name },
  });
  check("duplicate rename rejected (409)", dup.status === 409, `got ${dup.status}`);

  const emptyPatch = await api("/api/folders", { method: "PATCH", token: A, body: { id: p1.json.data.id } });
  check("empty PATCH rejected (400)", emptyPatch.status === 400, `got ${emptyPatch.status}`);

  const badHeader = await api("/api/folders", {
    method: "POST",
    token: A,
    rawBody: "name=x",
    headers: { "content-type": "text/plain" },
  });
  check("wrong content-type rejected (400)", badHeader.status === 400, `got ${badHeader.status}`);
}

console.log("=== 7. Pagination + search escaping ===");
{
  const badLimit = await api("/api/folders?limit=abc&page=abc");
  check(
    "limit=abc falls back to defaults",
    badLimit.json?.pagination?.limit === 100 && badLimit.json?.pagination?.page === 1,
    JSON.stringify(badLimit.json?.pagination)
  );
  const negLimit = await api("/api/folders?limit=-5");
  check("limit=-5 clamped to 1", negLimit.json?.pagination?.limit === 1, String(negLimit.json?.pagination?.limit));

  const regexSearch = await api("/api/folders?search=%28");
  check("regex metacharacters in search are safe (200)", regexSearch.status === 200, `got ${regexSearch.status}`);
}

console.log("=== 8. Concurrency: no lost writes ===");
{
  const before = await api(`/api/folders?search=RACE-${stamp}&limit=200`);
  const totalBefore = before.json?.pagination?.total ?? 0;

  const results = await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      api("/api/folders", {
        method: "POST",
        token: A,
        body: {
          name: `RACE-${stamp}-${i}`,
          department: "CSE",
          year: "2nd Year",
          color: "blue",
        },
      })
    )
  );
  const ok = results.filter((r) => r.status === 201).length;
  for (const r of results) if (r.json?.data?.id) createdFolderIds.push({ id: r.json.data.id, token: A });

  const after = await api(`/api/folders?search=RACE-${stamp}&limit=200`);
  const totalAfter = after.json?.pagination?.total ?? 0;
  check("all 25 concurrent creates return 201", ok === 25, `ok=${ok}`);
  check(
    "all 25 concurrent creates persist",
    totalAfter - totalBefore === 25,
    `before=${totalBefore} after=${totalAfter} lost=${25 - (totalAfter - totalBefore)}`
  );
}

console.log("=== 9. Recursive delete still works ===");
{
  const parent = await createFolder(A);
  const child = await createFolder(A, { parentId: parent.json.data.id });
  await api("/api/files", {
    method: "POST",
    token: A,
    body: {
      title: `DEL-FILE-${stamp}`,
      subject: `DEL-SUBJ-${stamp}`,
      department: "CSE",
      year: "2nd Year",
      type: "Notes",
      uploadedBy: "x",
      driveId: "d",
      color: "blue",
      folderId: child.json.data.id,
    },
  });
  const del = await api("/api/folders", { method: "DELETE", token: A, body: { id: parent.json.data.id } });
  check("recursive delete 200", del.status === 200, `got ${del.status}`);
  const childLookup = await api(`/api/folders?search=${encodeURIComponent(child.json.data.name)}`);
  check("child folder removed", !childLookup.json?.data?.some((f) => f.id === child.json.data.id));
  const fileLookup = await api(`/api/files?search=${encodeURIComponent(`DEL-FILE-${stamp}`)}`);
  check("child note removed", fileLookup.json?.pagination?.total === 0, String(fileLookup.json?.pagination?.total));

  const index = createdFolderIds.findIndex((x) => x.id === parent.json.data.id);
  if (index >= 0) createdFolderIds.splice(index, 1);
}

console.log("=== 10. Security headers ===");
{
  const res = await fetch(BASE + "/notes");
  check("X-Frame-Options present", Boolean(res.headers.get("x-frame-options")));
  check("X-Content-Type-Options present", res.headers.get("x-content-type-options") === "nosniff");
  check("CSP present", Boolean(res.headers.get("content-security-policy")));
  check("Referrer-Policy present", Boolean(res.headers.get("referrer-policy")));
  check("X-Powered-By absent", !res.headers.get("x-powered-by"));
}

console.log("=== Cleanup ===");
{
  const seen = new Set();
  for (const { id, token } of createdFolderIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    await api("/api/folders", { method: "DELETE", token, body: { id } }).catch(() => {});
  }
  console.log(`cleanup attempted for ${seen.size} folders`);
}

console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (fail > 0) {
  console.log("FAILURES:", failures.join(" | "));
  process.exitCode = 1;
}
