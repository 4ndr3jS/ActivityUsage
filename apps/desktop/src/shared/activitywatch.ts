import type {
  ActivityDevice,
  ActivityWatchBucket,
  ActivityWatchCategory,
  ActivityWatchPdf,
  ActivityWatchRange,
  ActivityWatchRecord,
  ActivityWatchSnapshot,
  ActivityWatchTab
} from "./desktop-api";
import { isPdfFilename, pageAddress, pdfFilenameFromUrl } from "./browser-page";

const ACTIVITYWATCH_API = "http://127.0.0.1:5600/api/0";
const PDF_BUCKET_TYPE = "document.pdf.current";
const MANUAL_BUCKET_TYPE = "activityusage.manual";
const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;
const MAX_EVENTS_PER_READ = 300_000;

interface RawBucket extends Record<string, unknown> {
  id?: unknown;
  type?: unknown;
  hostname?: unknown;
  last_updated?: unknown;
}

interface RawEvent extends Record<string, unknown> {
  timestamp?: unknown;
  duration?: unknown;
  data?: unknown;
}

interface BucketReadResult {
  bucket: ActivityWatchBucket;
  events: ActivityWatchRecord[];
  tabs: ActivityWatchTab[];
  pdfs: ActivityWatchPdf[];
}

export async function readActivityWatchData(value: unknown, api = ACTIVITYWATCH_API): Promise<ActivityWatchSnapshot> {
  const range = validateRange(value);
  const start = range.start === null ? null : Date.parse(range.start);
  const end = Date.parse(range.end);
  const bucketPayload = await requestJson(`${api}/buckets/`);
  const rawBuckets = Array.isArray(bucketPayload)
    ? bucketPayload
    : isRecord(bucketPayload)
      ? Object.values(bucketPayload)
      : [];
  const buckets = rawBuckets.filter(isRecord).map(bucket => bucket as RawBucket).filter(bucket => typeof bucket.id === "string");
  const sources = buckets.filter(bucket => isTrackedBucket(bucket) ||
    (range.includeBrowserTabs && (isTabBucket(bucket) || isPdfBucket(bucket))));
  const results = await Promise.all(sources.map(bucket => readBucket(api, bucket, start, end, range.includeBrowserTabs === true)));
  const eventCount = results.reduce((total, result) => total + result.events.length, 0);
  if (eventCount > MAX_EVENTS_PER_READ) {
    throw new Error("This ActivityWatch range contains too many events. Choose a shorter range.");
  }
  const latestManual = new Map<string, ActivityWatchRecord>();
  for (const event of results.flatMap(result => result.events)) {
    if (!event.manualId) continue;
    const previous = latestManual.get(event.manualId);
    const version = event.manualUpdatedAt ?? Date.parse(event.timestamp);
    const previousVersion = previous?.manualUpdatedAt ?? (previous ? Date.parse(previous.timestamp) : -Infinity);
    if (!previous || version >= previousVersion) latestManual.set(event.manualId, event);
  }
  const events = results.flatMap(result => result.events)
    .filter(event => !isDesktopShell(event))
    .filter(event => !event.manualId || latestManual.get(event.manualId) === event)
    .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));

  return {
    connected: true,
    fetchedAt: new Date().toISOString(),
    buckets: results.map(result => result.bucket),
    events,
    tabs: results.flatMap(result => result.tabs),
    ...(range.includeBrowserTabs ? { pdfs: results.flatMap(result => result.pdfs) } : {})
  };
}

export function validateRange(value: unknown): ActivityWatchRange {
  if (!isRecord(value) || (value.start !== null && typeof value.start !== "string") || typeof value.end !== "string") {
    throw new Error("Choose a valid ActivityWatch date range.");
  }
  const start = value.start === null ? null : Date.parse(value.start);
  const end = Date.parse(value.end);
  if (!Number.isFinite(end) || (start !== null && (!Number.isFinite(start) || end <= start || end - start > MAX_RANGE_MS))) {
    throw new Error("The ActivityWatch date range is invalid or too large.");
  }
  return { start: start === null ? null : new Date(start).toISOString(), end: new Date(end).toISOString(), includeBrowserTabs: value.includeBrowserTabs === true };
}

export async function readActivityWatchCategories(api = ACTIVITYWATCH_API): Promise<ActivityWatchCategory[]> {
  // ActivityWatch stores the merged active rule sets in the classes setting.
  const payload = await requestJson(`${api}/settings/classes`);
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((value): ActivityWatchCategory[] => {
    if (!isRecord(value) || !Array.isArray(value.name)) return [];
    const path = value.name.filter((part): part is string => typeof part === "string" && Boolean(part.trim()));
    if (!path.length) return [];
    const rule = isRecord(value.rule) ? value.rule : {};
    const priority = rule.priority ?? rule.weight;
    const fields = Array.isArray(rule.select_keys)
      ? rule.select_keys.filter((key): key is string => typeof key === "string" && Boolean(key))
      : [];
    return [{
      path,
      color: isRecord(value.data) ? asString(value.data.color) : null,
      rule: rule.type === "regex" && typeof rule.regex === "string" && rule.regex
        ? {
            pattern: rule.regex,
            ignoreCase: rule.ignore_case === true,
            priority: typeof priority === "number" && Number.isInteger(priority) ? priority : path.length * 10,
            fields: fields.length ? fields : ["app", "title"]
          }
        : null
    }];
  });
}

async function requestJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error(`ActivityWatch returned HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

function isPdfBucket(bucket: RawBucket): boolean {
  return bucket.type === PDF_BUCKET_TYPE;
}

function isTrackedBucket(bucket: RawBucket): boolean {
  if (isPdfBucket(bucket) || isTabBucket(bucket)) return false;
  if (bucket.type === MANUAL_BUCKET_TYPE) return true;
  const id = asString(bucket.id) ?? "";
  const type = asString(bucket.type) ?? "";
  return /currentwindow|aw-watcher-android|android/i.test(`${id} ${type}`);
}

function isTabBucket(bucket: RawBucket): boolean {
  return bucket.type === "web.tab.current";
}

/**
 * The Windows desktop shell reports itself as "Program Manager" under explorer.exe when no window
 * is focused. Counting it attributed idle desktop time to File Explorer (e.g. 56 minutes of
 * "File Explorer" from a lunch break), so the shell is not an application and is dropped.
 */
function isDesktopShell(record: ActivityWatchRecord): boolean {
  return record.app?.toLowerCase() === "explorer.exe" && record.title?.toLowerCase() === "program manager";
}

async function readBucket(api: string, bucket: RawBucket, start: number | null, end: number, includeBrowserTabs: boolean): Promise<BucketReadResult> {
  const id = asString(bucket.id) ?? "";
  const device = bucketDevice(bucket);
  const type = asString(bucket.type) ?? "Unknown watcher";
  const hostname = asString(bucket.hostname) ?? id;
  const lastUpdated = asString(bucket.last_updated);
  const base: ActivityWatchBucket = { id, type, hostname, lastUpdated, device, eventCount: 0, error: null };
  const query = new URLSearchParams({ end: new Date(end).toISOString() });
  if (start !== null) query.set("start", new Date(start).toISOString());

  try {
    const payload = await requestJson(`${api}/buckets/${encodeURIComponent(id)}/events?${query.toString()}`);
    if (!Array.isArray(payload)) return { bucket: { ...base, error: "ActivityWatch returned an unexpected event format." }, events: [], tabs: [], pdfs: [] };
    const events: ActivityWatchRecord[] = [];
    const tabs: ActivityWatchTab[] = [];
    const pdfs: ActivityWatchPdf[] = [];
    const keepEvents = isTrackedBucket(bucket);
    const keepTabs = includeBrowserTabs && isTabBucket(bucket);
    const keepPdfs = includeBrowserTabs && isPdfBucket(bucket) && device === "phone";
    for (const row of payload) {
      if (!isRecord(row)) continue;
      const record = normalizeEvent(row, id, device, start, end);
      if (!record) continue;
      const data = isRecord(row.data) ? row.data : {};
      if (type === MANUAL_BUCKET_TYPE) {
        if (Array.isArray(data.category)) {
          const category = data.category.filter((part): part is string =>
            typeof part === "string" && Boolean(part.trim()) && part.length <= 60).slice(0, 8);
          if (category.length) record.manualCategory = category;
        }
        if (typeof data.manualId === "string" && data.manualId.length <= 100) record.manualId = data.manualId;
        if (typeof data.manualUpdatedAt === "number" && Number.isFinite(data.manualUpdatedAt)) {
          record.manualUpdatedAt = data.manualUpdatedAt;
        }
      }
      if (keepEvents) events.push(record);
      if (keepPdfs && typeof data.filename === "string" && isPdfFilename(data.filename)) {
        pdfs.push({ timestamp: record.timestamp, duration: record.duration, bucketId: id, filename: data.filename });
      }
      if (keepTabs) {
        const url = asString(data.url);
        const address = pageAddress(url);
        const pdfFilename = pdfFilenameFromUrl(url);
        if (address) tabs.push({
          ...address, timestamp: record.timestamp, duration: record.duration, bucketId: id,
          browser: firstString(data.browser), title: record.title, ...(pdfFilename ? { pdfFilename } : {})
        });
      }
    }
    return { bucket: { ...base, eventCount: keepPdfs ? pdfs.length : keepTabs ? tabs.length : events.length }, events, tabs, pdfs };
  } catch {
    return { bucket: { ...base, error: "Could not read events from this watcher." }, events: [], tabs: [], pdfs: [] };
  }
}

function normalizeEvent(
  event: RawEvent,
  bucketId: string,
  device: ActivityDevice,
  rangeStart: number | null,
  rangeEnd: number
): ActivityWatchRecord | null {
  if (typeof event.timestamp !== "string") return null;
  const rawStart = Date.parse(event.timestamp);
  const duration = typeof event.duration === "number" ? event.duration : Number(event.duration);
  if (!Number.isFinite(rawStart) || !Number.isFinite(duration) || duration <= 0) return null;
  const start = rangeStart === null ? rawStart : Math.max(rawStart, rangeStart);
  const end = Math.min(rawStart + duration * 1000, rangeEnd);
  if (end <= start) return null;
  const data = isRecord(event.data) ? event.data : {};
  return {
    timestamp: new Date(start).toISOString(),
    duration: (end - start) / 1000,
    device,
    bucketId,
    app: firstString(data.app, data.app_name, data.application, data.package_name, data.package),
    title: firstString(data.title, data.window_title)
  };
}

function bucketDevice(bucket: RawBucket): ActivityDevice {
  const text = [bucket.id, bucket.hostname, bucket.type].map(value => asString(value) ?? "").join(" ").toLowerCase();
  return /android|phone|synced-from/.test(text) ? "phone" : "computer";
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 500);
  }
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
