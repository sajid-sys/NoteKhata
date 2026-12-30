import mongoose from "mongoose";
import Folder from "@/lib/models/Folder";
import DocFile from "@/lib/models/DocFile";
import { readJsonArray, updateJsonArray } from "@/lib/localData";
import { normalizeFolderRecord, type LocalFolderRecord } from "@/lib/localFolders";
import path from "path";
import { randomUUID } from "crypto";

/**
 * Both migrations are one-shot: the first caller starts the work, every other
 * caller awaits the same promise. Running them on every request caused
 * concurrent rewrites of the JSON files (and was a source of lost updates).
 */
let mongoMigrationPromise: Promise<void> | null = null;
let localMigrationPromise: Promise<void> | null = null;

const FOLDER_PATH = path.join(process.cwd(), ".data", "folders.json");
const FILE_PATH = path.join(process.cwd(), ".data", "files.json");

/**
 * Automatically migrates existing MongoDB files and folders.
 * Links files to folders by name (subject -> folder.name) and sets default fields.
 */
export function runMongoMigration(): Promise<void> {
  if (!mongoMigrationPromise) {
    mongoMigrationPromise = migrateMongo().catch((error) => {
      mongoMigrationPromise = null;
      throw error;
    });
  }
  return mongoMigrationPromise;
}

async function migrateMongo(): Promise<void> {
  try {
    console.log("[Migration] Checking MongoDB migration...");

    // 1. Ensure all folders have a parent and ownerId
    const unmigratedFolders = await Folder.find({
      $or: [{ parent: { $exists: false } }, { ownerId: { $exists: false } }],
    });

    if (unmigratedFolders.length > 0) {
      console.log(`[Migration] Migrating ${unmigratedFolders.length} folders...`);
      for (const folder of unmigratedFolders) {
        if (folder.parent === undefined) folder.parent = null;
        if (folder.ownerId === undefined) folder.ownerId = null;
        await folder.save();
      }
    }

    // 2. Ensure all files have folderId and ownerId
    const unmigratedFiles = await DocFile.find({
      $or: [
        { folderId: { $exists: false } },
        { folderId: null },
        { ownerId: { $exists: false } },
      ],
    });

    if (unmigratedFiles.length > 0) {
      console.log(`[Migration] Migrating ${unmigratedFiles.length} files...`);
      for (const file of unmigratedFiles) {
        if (file.ownerId === undefined) file.ownerId = null;

        if (!file.folderId) {
          let folder = await Folder.findOne({
            name: file.subject.trim(),
            year: file.year,
            department: file.department,
          });

          if (!folder) {
            console.log(
              `[Migration] Creating root folder "${file.subject}" for file "${file.title}"`
            );
            folder = await Folder.create({
              name: file.subject.trim(),
              year: file.year,
              department: file.department,
              color: file.color || "blue",
              parent: null,
              ownerId: null,
              filesCount: 0,
            });
          }

          file.folderId = folder._id as mongoose.Types.ObjectId;
        }

        await file.save();
      }
    }

    // 3. Recalculate filesCount for all folders
    const allFolders = await Folder.find({});
    for (const folder of allFolders) {
      const count = await DocFile.countDocuments({ folderId: folder._id });
      if (folder.filesCount !== count) {
        folder.filesCount = count;
        await folder.save();
      }
    }

    console.log("[Migration] MongoDB migration completed successfully!");
  } catch (error) {
    console.error("[Migration] Error running MongoDB migration:", error);
  }
}

/**
 * Automatically migrates local JSON folders and files.
 * Links files to folders by name (subject -> folder.name) and sets default fields.
 */
export function runLocalMigration(): Promise<void> {
  if (!localMigrationPromise) {
    localMigrationPromise = migrateLocal().catch((error) => {
      localMigrationPromise = null;
      throw error;
    });
  }
  return localMigrationPromise;
}

async function migrateLocal(): Promise<void> {
  try {
    console.log("[Migration] Checking Local JSON migration...");

    // 1. Normalize folders and default their fields. Any folder referenced by
    //    a file but missing from the store is created in the same pass.
    await updateJsonArray<unknown>(FOLDER_PATH, [], async (rawFolders) => {
      const folders = rawFolders
        .map(normalizeFolderRecord)
        .filter((folder): folder is LocalFolderRecord => folder !== null);

      const rawFiles = await readJsonArray<Record<string, unknown>>(FILE_PATH, []);
      const now = new Date().toISOString();

      for (const file of rawFiles) {
        if (file.folderId) continue;
        const subject = typeof file.subject === "string" ? file.subject.trim() : "";
        const year = typeof file.year === "string" ? file.year : "2nd Year";
        const department = typeof file.department === "string" ? file.department : "CSE";

        const match = folders.find(
          (folder) =>
            folder.name.toLowerCase() === subject.toLowerCase() &&
            folder.year === year &&
            folder.department === department
        );
        if (match) continue;

        folders.push({
          id: randomUUID(),
          name: subject || "Untitled",
          year,
          department,
          color: typeof file.color === "string" ? file.color : "blue",
          filesCount: 0,
          parentId: null,
          ownerId: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      return folders;
    });

    // 2. Ensure every file has an owner and a folder link.
    const folders = (
      await readJsonArray<unknown>(FOLDER_PATH, [])
    )
      .map(normalizeFolderRecord)
      .filter((folder): folder is LocalFolderRecord => folder !== null);

    await updateJsonArray<Record<string, unknown>>(FILE_PATH, [], (files) =>
      files.map((file) => {
        const next = { ...file };
        if (next.ownerId === undefined) next.ownerId = null;

        if (!next.folderId) {
          const subject = typeof next.subject === "string" ? next.subject.trim() : "";
          const year = typeof next.year === "string" ? next.year : "2nd Year";
          const department = typeof next.department === "string" ? next.department : "CSE";
          const match = folders.find(
            (folder) =>
              folder.name.toLowerCase() === subject.toLowerCase() &&
              folder.year === year &&
              folder.department === department
          );
          if (match) next.folderId = match.id;
        }

        return next;
      })
    );

    // 3. Recount folder files.
    const files = await readJsonArray<Record<string, unknown>>(FILE_PATH, []);
    await updateJsonArray<unknown>(FOLDER_PATH, [], (rawFolders) =>
      rawFolders
        .map(normalizeFolderRecord)
        .filter((folder): folder is LocalFolderRecord => folder !== null)
        .map((folder) => ({
          ...folder,
          filesCount: files.filter((file) => file.folderId === folder.id).length,
        }))
    );

    console.log("[Migration] Local JSON migration completed successfully!");
  } catch (error) {
    console.error("[Migration] Error running local JSON migration:", error);
  }
}
