import { app, autoUpdater, net } from "electron";
import type { DesktopUpdateState } from "../shared/desktop-api";
import {
  compareVersions,
  LATEST_RELEASE_URL,
  latestPublishedVersion,
  redactUpdateError,
  squirrelFeedURL
} from "./update-feed";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000;
const FIRST_CHECK_DELAY_MS = 10_000;

export interface AutoUpdateHooks {
  capture?: (event: string) => void;
  onStateChange?: (state: DesktopUpdateState) => void;
  onUpdateReady?: (install: () => void) => void;
}

export interface DesktopUpdater {
  getState(): DesktopUpdateState;
  check(): Promise<DesktopUpdateState>;
}

export function configureAutoUpdates(hooks: AutoUpdateHooks = {}): DesktopUpdater {
  const enabled = app.isPackaged && process.env.ACTIVITY_USAGE_SMOKE_TEST !== "1";
  const currentVersion = app.getVersion();
  const feedURL = squirrelFeedURL(process.platform, process.arch, currentVersion);
  const firstRunUntil = process.argv.includes("--squirrel-firstrun") ? Date.now() + FIRST_CHECK_DELAY_MS : 0;
  let state: DesktopUpdateState = {
    status: enabled ? "idle" : "unavailable",
    currentVersion,
    availableVersion: null,
    error: null
  };
  let initialTimer: NodeJS.Timeout | undefined;
  let timer: NodeJS.Timeout | undefined;
  let watchdog: NodeJS.Timeout | undefined;

  function clearWatchdog(): void {
    if (watchdog) clearTimeout(watchdog);
    watchdog = undefined;
  }

  function publish(patch: Partial<DesktopUpdateState>): void {
    state = { ...state, error: null, ...patch };
    hooks.onStateChange?.(state);
  }

  function stopChecking(): void {
    clearTimeout(initialTimer);
    clearInterval(timer);
    clearWatchdog();
  }

  function failed(error: unknown): void {
    clearWatchdog();
    console.error(`Update check failed: ${redactUpdateError(error instanceof Error ? error.message : "unknown")}`);
    publish({ status: "error", error: "Unable to update. Check your connection and try again." });
  }

  async function check(): Promise<DesktopUpdateState> {
    // A second Squirrel check would download the same update again.
    if (!enabled || state.status === "checking" || state.status === "downloading" || state.status === "ready") return state;
    if (Date.now() < firstRunUntil) {
      publish({ status: "error", error: "Finishing installation. Try checking again in a few seconds." });
      return state;
    }
    publish({ status: "checking", availableVersion: null });
    clearWatchdog();
    watchdog = setTimeout(() => failed(new Error("Update check timed out")), 45_000);
    watchdog.unref();
    hooks.capture?.("desktop_update_checked");
    try {
      if (feedURL) {
        autoUpdater.setFeedURL({ url: feedURL });
        autoUpdater.checkForUpdates();
      } else {
        // Linux releases are portable; the available state opens the download page.
        const response = await net.fetch(LATEST_RELEASE_URL, {
          cache: "no-cache",
          signal: AbortSignal.timeout(30_000)
        });
        if (!response.ok) throw new Error(`Release check returned ${response.status}`);
        const version = latestPublishedVersion(await response.json());
        if (!version) throw new Error("The release feed did not contain a valid version");
        const available = compareVersions(version, currentVersion) > 0;
        clearWatchdog();
        publish({ status: available ? "available" : "current", availableVersion: available ? version : null });
        if (available) hooks.capture?.("desktop_update_available");
      }
    } catch (error) {
      failed(error);
    }
    return state;
  }

  if (enabled) {
    if (feedURL) {
      autoUpdater.on("update-available", () => {
        clearWatchdog();
        hooks.capture?.("desktop_update_available");
        publish({ status: "downloading" });
      });
      autoUpdater.on("update-not-available", () => {
        clearWatchdog();
        publish({ status: "current", availableVersion: null });
      });
      autoUpdater.on("update-downloaded", (_event, _notes, releaseName) => {
        clearWatchdog();
        hooks.capture?.("desktop_update_downloaded");
        stopChecking();
        hooks.onUpdateReady?.(() => autoUpdater.quitAndInstall());
        publish({ status: "ready", availableVersion: releaseName || null });
      });
      autoUpdater.on("error", failed);
    }
    initialTimer = setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
    initialTimer.unref();
    timer = setInterval(() => void check(), CHECK_INTERVAL_MS);
    timer.unref();
    app.once("before-quit", stopChecking);
  }
  return { getState: () => state, check };
}
