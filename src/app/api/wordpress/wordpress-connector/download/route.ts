import JSZip from "jszip";
import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";

const PLUGIN_ROOT = path.join(process.cwd(), "wordpress-source-connector");
const PUBLIC_ZIP_PATH = path.join(
  process.cwd(),
  "public",
  "wordpress-source-connector.zip",
);
const ZIP_NAME = "migration-master-connector.zip";
const PLUGIN_FOLDER_NAME = "migration-master-connector";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")?.trim();
  const appUrl = request.nextUrl.searchParams.get("appUrl")?.trim();
  const projectName =
    request.nextUrl.searchParams.get("projectName")?.trim() ?? "";

  const zip = new JSZip();
  const pluginFolder = zip.folder(PLUGIN_FOLDER_NAME);

  if (!pluginFolder) {
    return NextResponse.json(
      { message: "Failed to create plugin archive" },
      { status: 500 },
    );
  }

  // Try to build from the plugin source folder (development). In production on
  // Vercel, .vercelignore excludes /wordpress-source-connector from the
  // deployment bundle, so fall back to the pre-built static zip in public/.
  try {
    await fs.readdir(PLUGIN_ROOT, { withFileTypes: true });
    await addDirectoryToZip(pluginFolder, PLUGIN_ROOT);
  } catch {
    // Source folder not available (production on Vercel): load the static zip
    // and copy its contents into the plugin folder.
    const staticZipBuffer = await fs.readFile(PUBLIC_ZIP_PATH);
    const loaded = await JSZip.loadAsync(staticZipBuffer);

    for (const [name, entry] of Object.entries(loaded.files)) {
      if (entry.dir) continue;
      const content = await loaded.file(name)?.async("nodebuffer");
      if (!content) continue;

      // Strip any leading folder path so files land directly inside the
      // plugin folder, regardless of how the static zip was structured.
      const fileName = name.split("/").pop();
      if (fileName) pluginFolder.file(fileName, content);
    }
  }

  // Inject mmc-config.json inside the plugin folder (where the plugin looks
  // for it via plugin_dir_path(__FILE__)).
  if (token && appUrl) {
    pluginFolder.file(
      "mmc-config.json",
      JSON.stringify(
        {
          app_url: appUrl,
          connection_token: token,
          project_name: projectName,
          auto_connect: true,
        },
        null,
        2,
      ),
    );
  }

  try {
    const blob = await zip.generateAsync({ type: "nodebuffer" });
    const file = new Blob([new Uint8Array(blob)], { type: "application/zip" });
    const safeProject = projectName ? `-${slugify(projectName)}` : "";

    return new NextResponse(file, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${ZIP_NAME.replace(".zip", `${safeProject}.zip`)}"`,
        "Content-Length": String(blob.length),
      },
    });
  } catch (error: any) {
    console.error("Failed to generate connector zip:", error);
    return NextResponse.json(
      { message: error?.message || "Failed to generate connector zip" },
      { status: 500 },
    );
  }
}

async function addDirectoryToZip(zipFolder: JSZip, dirPath: string) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      const childFolder = zipFolder.folder(entry.name);

      if (childFolder) {
        await addDirectoryToZip(childFolder, fullPath);
      }

      continue;
    }

    const file = await fs.readFile(fullPath);
    zipFolder.file(entry.name, file);
  }
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
