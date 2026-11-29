import type {
  ChannelAboutResult,
  ChannelLink,
  ChannelPlaylist,
  ChannelVideo,
  Thumbnail,
} from "../types";
import { toSeconds } from "./utils";

type AnyRecord = Record<string, any>;

const readText = (value: any): string => {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  if (typeof value.content === "string") return value.content;
  if (typeof value.simpleText === "string") return value.simpleText;
  if (typeof value.text === "string") return value.text;
  if (Array.isArray(value.runs)) return value.runs.map(readText).join("");
  return "";
};

const walk = (value: any, visit: (item: AnyRecord) => void): void => {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item) => walk(item, visit));
    return;
  }
  visit(value);
  Object.values(value).forEach((item) => walk(item, visit));
};

const findContentRenderers = (value: any, keys: string[]): AnyRecord[] => {
  const found: AnyRecord[] = [];
  walk(value, (item) => {
    for (const key of keys) {
      if (item[key] && typeof item[key] === "object" && !Array.isArray(item[key])) {
        found.push(item[key]);
        // Prevent double-counting if a single item has multiple relevant keys
        break;
      }
    }
  });
  // Deduplicate by contentId if available, or simply return the collected items
  const uniqueFound = Array.from(new Map(found.map(item => [item.contentId || JSON.stringify(item), item])).values());
  return uniqueFound;
};

const toThumbnails = (value: any): Thumbnail[] => {
  const sources = Array.isArray(value)
    ? value
    : value?.thumbnails ?? value?.sources ?? value?.image?.sources ?? [];
  if (!Array.isArray(sources)) return [];
  return sources
    .filter((item: any) => typeof item?.url === "string" && item.url)
    .map((item: any) => ({
      url: item.url.startsWith("//") ? `https:${item.url}` : item.url,
      width: Number.isFinite(Number(item.width)) ? Number(item.width) : 0,
      height: Number.isFinite(Number(item.height)) ? Number(item.height) : 0,
    }));
};

const unwrapYoutubeRedirect = (url: string): string => {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith("youtube.com") && parsed.pathname === "/redirect") {
      const target = parsed.searchParams.get("q");
      if (target) {
        const safe = new URL(target);
        if (safe.protocol === "http:" || safe.protocol === "https:") return safe.toString();
      }
    }
  } catch {
    // Keep the displayed URL when it is not a valid absolute URL.
  }
  return url.startsWith("//") ? `https:${url}` : url;
};

const getViewModelTitle = (item: AnyRecord): string =>
  readText(item?.metadata?.lockupMetadataViewModel?.title) ||
  readText(item?.title) ||
  readText(item?.headline);

const getViewModelThumbnail = (item: AnyRecord): Thumbnail[] => {
  const image = item?.contentImage?.thumbnailViewModel?.image;
  const collection = item?.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image;
  return toThumbnails(image?.sources?.length ? image.sources : collection?.sources ?? image);
};

const getWatchId = (item: AnyRecord): string => {
  if (typeof item?.videoId === "string") return item.videoId;
  if (typeof item?.contentId === "string" && /^[\w-]{11}$/.test(item.contentId)) return item.contentId;
  let id = "";
  walk(item, (node) => {
    if (!id && typeof node.videoId === "string") id = node.videoId;
  });
  if (id) return id;
  const url = item?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ??
    item?.rendererContext?.commandContext?.onTap?.innertubeCommand?.commandMetadata?.webCommandMetadata?.url;
  try {
    return new URL(url, "https://www.youtube.com").searchParams.get("v") ?? "";
  } catch {
    return "";
  }
};

const getPlaylistId = (item: AnyRecord): string => {
  if (typeof item?.playlistId === "string") return item.playlistId;
  if (typeof item?.contentId === "string" && item.contentId.startsWith("PL")) return item.contentId;
  let id = "";
  walk(item, (node) => {
    if (!id && typeof node.playlistId === "string") id = node.playlistId;
  });
  if (id) return id;
  const url = item?.rendererContext?.commandContext?.onTap?.innertubeCommand?.commandMetadata?.webCommandMetadata?.url;
  try {
    return new URL(url, "https://www.youtube.com").searchParams.get("list") ?? "";
  } catch {
    return "";
  }
};

const getMetadataParts = (item: AnyRecord): string[] => {
  const rows = item?.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? [];
  return rows.flatMap((row: any) => (row?.metadataParts ?? []).map((part: any) =>
    part?.accessibilityLabel || readText(part?.text)
  )).filter(Boolean);
};

const getDuration = (item: AnyRecord): string => {
  const strings: string[] = [];
  walk(item?.contentImage ?? item, (node) => {
    if (typeof node.text === "string" && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(node.text)) strings.push(node.text);
    if (typeof node.label === "string" && /^\d+ minutes?(, \d+ seconds?)?$/.test(node.label)) strings.push(node.label);
  });
  const direct = readText(item?.lengthText) || readText(item?.thumbnailOverlays?.[0]?.thumbnailOverlayTimeStatusRenderer?.text);
  return direct || strings[0] || "";
};

const getDurationSeconds = (duration: string): number => {
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(duration)) return toSeconds(duration);
  const match = duration.match(/(?:(\d+)\s*hours?)?\s*(?:(\d+)\s*minutes?)?\s*(?:(\d+)\s*seconds?)?/i);
  if (!match || !match[0].trim()) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
};

const getAboutViewModel = (initialData: AnyRecord): AnyRecord | null => {
  const renderers = findContentRenderers(initialData, ["aboutChannelRenderer"]);
  const renderer = renderers[0];
  return renderer?.metadata?.aboutChannelViewModel ?? null;
};

export const parseChannelAbout = (raw: AnyRecord): ChannelAboutResult => {
  const vm = getAboutViewModel(raw.initialData ?? raw);
  const metadata = raw.metadata ?? {};
  const linkItems = (vm?.links ?? []).flatMap((item: any) => item?.channelExternalLinkViewModel ? [item.channelExternalLinkViewModel] : []);
  const links: ChannelLink[] = linkItems.map((item: any) => {
    const displayed = readText(item.title) || readText(item.link);
    const commandUrl = item?.link?.commandRuns?.[0]?.onTap?.innertubeCommand?.commandMetadata?.webCommandMetadata?.url ??
      item?.link?.commandRuns?.[0]?.onTap?.innertubeCommand?.urlEndpoint?.url;
    return { title: displayed, url: unwrapYoutubeRedirect(commandUrl || readText(item.link)) };
  }).filter((item: ChannelLink) => item.title && item.url);

  return {
    id: vm?.channelId ?? metadata.externalId ?? "",
    url: (vm?.canonicalChannelUrl ?? metadata.channelUrl ?? raw.url ?? "").replace(/^http:\/\//i, "https://"),
    description: vm?.description ?? metadata.description ?? "",
    country: vm?.country ?? "",
    subscriberCount: vm?.subscriberCountText ?? "",
    viewCount: vm?.viewCountText ?? "",
    videoCount: vm?.videoCountText ?? "",
    joinedDate: readText(vm?.joinedDateText),
    links,
  };
};

export const parseChannelVideos = (initialData: AnyRecord): ChannelVideo[] => {
  const videos: ChannelVideo[] = [];
  const seen = new Set<string>();
  const add = (renderer: AnyRecord, legacy = false) => {
    const id = legacy ? renderer.videoId : getWatchId(renderer);
    if (!id || seen.has(id)) return;
    const title = legacy ? readText(renderer.title) : getViewModelTitle(renderer);
    if (!title) return;
    seen.add(id);
    const thumbnails = legacy ? toThumbnails(renderer.thumbnail?.thumbnails) : getViewModelThumbnail(renderer);
    const metadata = getMetadataParts(renderer);
    const duration = getDuration(renderer);
    const views = metadata.find((value) => /views?/i.test(value)) ?? readText(renderer.viewCountText);
    const publishedTime = metadata.find((value) => /ago|streamed|premiered|yesterday|today/i.test(value)) ?? readText(renderer.publishedTimeText);
    let live = false;
    walk(renderer, (node) => {
      const text = typeof node.text === "string" ? node.text : "";
      if (/^(LIVE|UPCOMING|PREMIERE)$/i.test(text)) live = true;
      if (typeof node.label === "string" && /\b(LIVE|UPCOMING|PREMIERE)\b/i.test(node.label)) live = true;
    });
    videos.push({
      id,
      title,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnails,
      duration,
      durationSeconds: getDurationSeconds(duration),
      views,
      publishedTime,
      isLive: live,
    });
  };

  const videoRenderers = findContentRenderers(initialData, ["videoRenderer", "gridVideoRenderer", "lockupViewModel"]);
  videoRenderers.forEach((item) => {
    const isLockupVideo = item.contentType === "LOCKUP_CONTENT_TYPE_VIDEO";
    if (isLockupVideo) {
      add(item);
    } else {
      add(item, true);
    }
  });
  return videos;
};

export const parseChannelPlaylists = (initialData: AnyRecord): ChannelPlaylist[] => {
  const playlists: ChannelPlaylist[] = [];
  const seen = new Set<string>();
  const add = (renderer: AnyRecord) => {
    const id = getPlaylistId(renderer);
    const title = getViewModelTitle(renderer) || readText(renderer.title);
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    const badgeText: string[] = [];
    walk(renderer.contentImage ?? renderer, (node) => {
      if (typeof node.text === "string" && /\d[\d,.]*\s+videos?/i.test(node.text)) badgeText.push(node.text);
    });
    const metadata = getMetadataParts(renderer);
    const countText = badgeText[0] ?? metadata.find((value) => /videos?/i.test(value)) ?? "";
    playlists.push({
      id,
      title,
      url: `https://www.youtube.com/playlist?list=${id}`,
      thumbnails: getViewModelThumbnail(renderer).length
        ? getViewModelThumbnail(renderer)
        : toThumbnails(renderer.thumbnail?.thumbnails),
      videoCount: countText || readText(renderer.videoCountText) || readText(renderer.videoCount),
    });
  };

  const playlistRenderers = findContentRenderers(initialData, ["lockupViewModel", "playlistRenderer", "gridPlaylistRenderer", "compactPlaylistRenderer"]);
  playlistRenderers.forEach(add);
  return playlists;
};
