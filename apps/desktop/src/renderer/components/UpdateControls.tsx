import { Spinner } from "@heroui/react";
import type { DesktopUpdateState } from "../../shared/desktop-api";
import { DownloadIcon } from "../icons";

interface UpdateControlsProps {
  state: DesktopUpdateState | null;
  onCheck(): Promise<void>;
  onInstall(): Promise<void>;
}

export function UpdateTag({ state, onCheck, onInstall }: UpdateControlsProps): React.JSX.Element | null {
  if (!state || !["downloading", "ready", "available", "error"].includes(state.status)) return null;
  const downloading = state.status === "downloading";
  const failed = state.status === "error";
  const description = downloading ? "Downloading update" : failed ? "Update check failed" : "New update available";
  const title = downloading ? "Downloading the update in the background" : failed
    ? `${state.error ?? "Unable to update."} Check for updates again.`
    : state.status === "ready" ? "Update and restart Activity Usage" : "Download the latest version of Activity Usage";
  return (
    <button
      aria-label={`${description}. ${title}`}
      className="atlas-update-tag no-drag"
      disabled={downloading}
      onClick={() => void (failed ? onCheck() : onInstall())}
      title={title}
      type="button"
    >
      <span className="atlas-update-tag__description">{description}</span>
      {downloading ? <Spinner aria-hidden="true" size="sm" /> : <><DownloadIcon /><span>{failed ? "Retry" : "Update"}</span></>}
    </button>
  );
}
