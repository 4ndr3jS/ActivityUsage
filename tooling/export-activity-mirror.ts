import { resolveMirrorExportUserDataDirectory, runMirrorExportCli } from "../apps/desktop/src/shared/activity-mirror-export";

process.exitCode = await runMirrorExportCli(process.argv.slice(2), {
  userDataDir: resolveMirrorExportUserDataDirectory()
});
