import type {
  SearchOptions,
  SearchType,
  RawResult,
  RawPlaylistResult,
  SortType,
  RawVideoDetails,
  RawSearchResult,
  PlaylistOptions,
  VideoOptions,
} from "./types";
import {
  TypeFilters,
  DefaultOptions,
  ExpectedSorts,
  ExpectedTypes,
  SearchUrl,
  ContentObjectKey,
  PlaylistUrl,
  SortFilters,
  WatchUrl,
  UserAgent,
} from "./utils/constants";
import { parseAlerts } from "./helper";
import { fetchHtmlData } from "./utils/http";
import { getNormalizedQueryFreeUrl } from "./utils/utils";
import { YtSearchError } from "./utils/errors";

const sleepMs = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/**
 * Searches YouTube for videos, channels, or playlists.
 *
 * @param query - The search query string.
 * @param options - Search options (type, sort, limit).
 * @returns A promise that resolves to raw YouTube renderer objects.
 * @throws If query or options are invalid, or if no results are found.
 */
const fetchResultDataFromYT = async (
  query: string,
  options: SearchOptions = DefaultOptions
): Promise<RawSearchResult> => {
  if (typeof query !== "string" || query.trim() === "") {
    throw new YtSearchError(
      "INVALID_QUERY",
      "Invalid search query. Must be a non-empty string.",
      { query }
    );
  }

  options = { ...DefaultOptions, ...options };

  if (!ExpectedTypes.includes(options.type!)) {
    throw new YtSearchError(
      "INVALID_TYPE",
      `Invalid type option. Expected one of: ${ExpectedTypes.join(", ")}`,
      { options }
    );
  }
  if (!ExpectedSorts.includes(options.sort!)) {
    throw new YtSearchError(
      "INVALID_SORT",
      `Invalid sort option. Expected one of: ${ExpectedSorts.join(", ")}`,
      { options }
    );
  }

  const _queryOptions = {
    app: "desktop",
    search_query: query,
    hl: options.language ?? "en",
    gl: options.region ?? "US",
    sp:
      options.sort === ExpectedSorts[0]
        ? TypeFilters[options.type as SearchType]
        : SortFilters[options.type as SearchType][options.sort as SortType],
  };

  try {
    const maxRetries = 3;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const html = await fetchHtmlData(SearchUrl, {
          params: _queryOptions,
        });

        // Parse ytInitialData from the HTML response
        const match = html.match(/var ytInitialData = ({.*?});\s*<\/script>/s);
        if (!match) {
          throw new YtSearchError(
            "PARSE_ERROR",
            "Failed to parse YouTube initial data.",
            { query }
          );
        }

        const initialData = JSON.parse(match[1]!);

        let data =
          initialData.contents.twoColumnSearchResultsRenderer.primaryContents
            .sectionListRenderer.contents;

        let index: number | undefined;
        let confirm = false;

        for (let i = 0; i < data.length; i++) {
          if (confirm) break;
          if (data[i].hasOwnProperty("itemSectionRenderer")) {
            for (let j = 0; j < data[i].itemSectionRenderer.contents.length; j++) {
              if (
                data[i].itemSectionRenderer.contents[j].hasOwnProperty(
                  ContentObjectKey[options.type!]
                )
              ) {
                index = i;
                confirm = true;
                break;
              }
            }
          }
        }

        if (
          index !== undefined &&
          typeof data[index] === "object" &&
          data[index].hasOwnProperty("itemSectionRenderer")
        ) {
          let apiToken =
            html.split('INNERTUBE_API_KEY":"')[1]?.split('"')[0] ??
            html.split('innertubeApiKey":"')[1]?.split('"')[0];

          let clientVersion =
            html.split('"INNERTUBE_CLIENT_VERSION":"')[1]?.split('"')[0] ??
            html.split('"clientVersion":"')[1]?.split('"')[0] ??
            "2.20250911.00.00";

          const result: RawResult[] = data[index].itemSectionRenderer.contents;
          const ContinueObject: RawResult = data.filter((c:any) =>
            c.hasOwnProperty("continuationItemRenderer")
          );
          let continueToken: string | null = null;
          if (ContinueObject.length > 0) {
            continueToken =
              ContinueObject[0]?.continuationItemRenderer?.continuationEndpoint
                ?.continuationCommand?.token ??
              ContinueObject[0]?.continuationItemRenderer?.continuationEndpoint?.commandExecutorCommand?.commands?.find(
                (c: any) => c.hasOwnProperty("continuationCommand")
              )?.continuationCommand?.token ??
              null;
          }
          
          return {
            apiToken,
            clientVersion,
            continueToken,
            result,
            estimatedResults: parseInt(initialData?.estimatedResults || "0"),
          };
        } else {
          throw new YtSearchError("NO_RESULTS", `No results were found.`, {
            query,
            options,
          });
        }
      } catch (err) {
        if (err instanceof YtSearchError && err.code === "NO_RESULTS" && attempt < maxRetries) {
          const backoffMs = 1500 * Math.pow(2, attempt);
          await sleepMs(backoffMs);
          continue;
        }
        throw err;
      }
    }
    throw new YtSearchError("NO_RESULTS", `No results were found after ${maxRetries + 1} attempts.`, {
      query,
      options,
    });
  } catch (error) {
    if (error instanceof YtSearchError) throw error;
    throw new YtSearchError(
      "UNKNOWN",
      `Unexpected error in fetchResultDataFromYT: ${String(error)}`,
      {
        query,
        options,
        originalError: error,
      }
    );
  }
};

/**
 * Fetches playlist metadata and the first page of videos from YouTube.
 *
 * @param playListID - The playlist ID (e.g. `"PLBCF2DAC6FFB574DE"`).
 * @returns {Promise<RawPlaylistResult>} Object containing:
 * - `apiToken` {string} - Extracted YouTube API token.
 * - `clientVersion` {string} - YouTube client version (used in API requests).
 * - `continueToken` {string | null} - Token for the next page of videos (if any).
 * - `playlistInfo` {unknown} - Playlist metadata (parsed from header).
 * - `videos` {RawResult[]} - List of raw video renderer objects.
 *
 * @throws {YtSearchError} If:
 * - `playListID` is invalid.
 * - YouTube HTML could not be parsed.
 * - Playlist is invalid or has no videos.
 * - A YouTube error alert is returned.
 */
const fetchPlayListDataFromYT = async (
  playListID: string,
  options: PlaylistOptions = {}
): Promise<RawPlaylistResult> => {
  if (typeof playListID !== "string" || playListID.trim() === "") {
    throw new YtSearchError(
      "INVALID_PLAYLIST",
      "Invalid playList ID. It must be a non-empty string.",
      { playListID }
    );
  }

  const _queryOptions = {
    app: "desktop",
    list: playListID,
    hl: options.language ?? "en",
    gl: options.region ?? "US",
  };

  try {
    const html = await fetchHtmlData(getNormalizedQueryFreeUrl(PlaylistUrl), {
      params: _queryOptions,
    });

    // Parse ytInitialData from the HTML response. YouTube now inserts
    // whitespace between the assignment's semicolon and the closing script.
    const match = html.match(/var ytInitialData = ({.*?});\s*<\/script>/s);
    if (!match) {
      throw new YtSearchError(
        "PARSE_ERROR",
        "Failed to parse YouTube initial data Or Invalid playlist.",
        { playListID }
      );
    }

    const initialData = JSON.parse(match[1]!);

    // Check if response contains error alerts
    if (initialData.alerts?.length) {
      const alerts = parseAlerts(initialData.alerts);

      // Find if any are errors
      const errorAlert = alerts.find((a) => a.type === "ERROR");
      if (errorAlert) {
        throw new YtSearchError("YOUTUBE_ERROR", errorAlert.message);
      }

      // Otherwise, log warnings but continue
      const warnings = alerts.filter((a) => a.type !== "ERROR");
      if (warnings.length) {
        console.warn(
          "Playlist warnings:",
          warnings.map((w) => w.message)
        );
      }
    }

    // Navigate down to playlist contents
    const tabs =
      initialData.contents.twoColumnBrowseResultsRenderer?.tabs ?? [];
    const sectionList =
      tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];

    const playlistInfo = initialData.header.pageHeaderRenderer;

    // Playlist pages now use `lockupViewModel` directly in the item section.
    // Keep the legacy `playlistVideoListRenderer` path for older responses.
    let playlistData: any[] = [];
    for (const section of sectionList) {
      const contents = section.itemSectionRenderer?.contents;
      if (contents) {
        for (const content of contents) {
          if (content.playlistVideoListRenderer) {
            playlistData = content.playlistVideoListRenderer.contents;
            break;
          }
        }

        if (contents.some((content: any) => content.lockupViewModel)) {
          playlistData = contents;
        }

        if (playlistData.length) break;
      }
    }

    if (!playlistData.length) {
      throw new YtSearchError(
        "NO_PLAYLIST_RESULTS",
        "No videos found in playlist.",
        { playListID }
      );
    }

    // Filter out continuation tokens (they appear for load-more)
    const videos: RawResult[] = playlistData.filter(
      (c) => c.playlistVideoRenderer || c.lockupViewModel
    );
    const ContinueObject: RawResult[] = playlistData.filter(
      (c) => c.continuationItemRenderer || c.continuationItemViewModel
    );

    let continueToken: string | null = null;
    if (ContinueObject.length > 0) {
      continueToken =
        ContinueObject[0]?.continuationItemRenderer?.continuationEndpoint
          ?.continuationCommand?.token ??
        ContinueObject[0]?.continuationItemRenderer?.continuationEndpoint?.commandExecutorCommand?.commands?.find(
          (c: any) => c.hasOwnProperty("continuationCommand")
        )?.continuationCommand?.token ??
        ContinueObject[0]?.continuationItemViewModel?.continuationCommand
          ?.innertubeCommand?.continuationCommand?.token ??
        null;
    }

    let apiToken =
      html.split('INNERTUBE_API_KEY":"')[1]?.split('"')[0] ??
      html.split('innertubeApiKey":"')[1]?.split('"')[0];

    let clientVersion =
      html.split('"INNERTUBE_CLIENT_VERSION":"')[1]?.split('"')[0] ??
      html.split('"clientVersion":"')[1]?.split('"')[0] ??
      "2.20250911.00.00";

    return {
      apiToken,
      clientVersion,
      continueToken,
      playlistInfo,
      videos,
    };
  } catch (error: unknown) {
    if (error instanceof YtSearchError) throw error;
    throw new YtSearchError(
      "UNKNOWN",
      `Unexpected error in fetchPlayListDataFromYT: ${String(error)}`,
      {
        playListID,
        originalError: error,
      }
    );
  }
};

/**
 * Fetches raw video data from YouTube watch page.
 *
 * @param videoID - YouTube video ID
 * @returns Parsed raw details including videoDetails, microFormat,
 *          primary info renderer and secondary info renderer
 * @throws {YtSearchError} When videoID is invalid, parsing fails, or network errors occur
 */
const fetchVideoDataFromYT = async (
  videoID: string,
  options: VideoOptions = {}
): Promise<RawVideoDetails> => {
  if (typeof videoID !== "string" || videoID.trim() === "") {
    throw new YtSearchError(
      "INVALID_VIDEO",
      "Invalid video ID. It must be a non-empty string.",
      { videoID }
    );
  }

  const _queryOptions = {
    app: "desktop",
    v: videoID,
    hl: options.language ?? "en",
    gl: options.region ?? "US"
  };

  const _headerOptions = {
    "user-agent": UserAgent,
    accept: "text/html",
    "accept-encoding": "gzip",
    "accept-language": `${_queryOptions.hl}-${_queryOptions.gl}`,
  };

  try {
    const html = await fetchHtmlData(getNormalizedQueryFreeUrl(WatchUrl), {
      params: _queryOptions,
      headers: _headerOptions,
    });

    const _initialData = html.match(/var ytInitialData = ({.*?});<\/script>/s);
    if (!_initialData) {
      throw new YtSearchError(
        "PARSE_ERROR",
        "Failed to parse YouTube initial data Or Invalid video.",
        { videoID }
      );
    }

    const _initialPlayerData = html.match(
      /var ytInitialPlayerResponse\s*=\s*(\{.*?\});/s
    );
    if (!_initialPlayerData) {
      throw new YtSearchError(
        "PARSE_ERROR",
        "Failed to parse YouTube initial player data Or Invalid video.",
        { videoID }
      );
    }

    const initialData = JSON.parse(_initialData[1]!);
    const initialPlayerData = JSON.parse(_initialPlayerData[1]!);

    const playability = initialPlayerData.playabilityStatus;
    if (!playability || playability.status !== "OK") {
      throw new YtSearchError(
        "YOUTUBE_ERROR",
        playability?.reason ||
          playability?.messages?.[0] ||
          "Video is not avalable (private, unavailable, or invalid).",
        { videoID, playabilityStatus: playability }
      );
    }

    const contentArray =
      initialData.contents.twoColumnWatchNextResults.results.results.contents ||
      [];
    const videoPrimaryInfoRenderer = contentArray.find((c: any) =>
      c.hasOwnProperty("videoPrimaryInfoRenderer")
    ).videoPrimaryInfoRenderer;
    const videoSecondaryInfoRenderer = contentArray.find((c: any) =>
      c.hasOwnProperty("videoSecondaryInfoRenderer")
    ).videoSecondaryInfoRenderer;
    const videoDetails = initialPlayerData.videoDetails;
    const microFormat = initialPlayerData.microformat.playerMicroformatRenderer;

    return {
      videoDetails,
      microFormat,
      videoPrimaryInfo: videoPrimaryInfoRenderer,
      videoSecondaryInfo: videoSecondaryInfoRenderer,
    };
  } catch (error: unknown) {
    if (error instanceof YtSearchError) throw error;
    throw new YtSearchError(
      "UNKNOWN",
      `Unexpected error in fetchVideoDataFromYT: ${String(error)}`,
      {
        videoID,
        originalError: error,
      }
    );
  }
};



/**
 * Fetches the public YouTube channel page and returns its initial page data.
 * Accepts a channel ID, @handle, or canonical YouTube channel URL.
 */
const fetchChannelDataFromYT = async (
  channel: string,
  language = "en",
  region = "US",
  tab: "about" | "videos" | "playlists" | null = null
): Promise<RawResult> => {
  if (typeof channel !== "string" || channel.trim() === "") {
    throw new YtSearchError(
      "INVALID_CHANNEL",
      "Invalid channel identifier. Provide a channel ID, @handle, or YouTube channel URL.",
      { channel }
    );
  }

  const input = channel.trim();
  let path: string;
  try {
    if (/^https?:\/\//i.test(input)) {
      const parsed = new URL(input);
      if (!/(^|\.)youtube\.com$/i.test(parsed.hostname)) {
        throw new Error("The URL must belong to youtube.com");
      }
      path = parsed.pathname.replace(/\/(about|videos|playlists|shorts|streams|featured)\/?$/i, "");
    } else if (/^UC[a-zA-Z0-9_-]{22}$/.test(input)) {
      path = `/channel/${input}`;
    } else if (input.startsWith("@")) {
      path = `/${encodeURIComponent(input)}`;
    } else if (/^(c|user)\/[a-zA-Z0-9._-]+$/.test(input)) {
      path = `/${input.split("/").map(encodeURIComponent).join("/")}`;
    } else {
      // Treat a plain string as a channel handle, while avoiding arbitrary paths.
      path = `/@${encodeURIComponent(input.replace(/^@/, ""))}`;
    }
  } catch (error) {
    throw new YtSearchError("INVALID_CHANNEL", "Invalid YouTube channel URL.", {
      channel,
      originalError: error,
    });
  }

  const basePath = path.replace(/\/$/, "");
  const url = `https://www.youtube.com${tab ? `${basePath}/${tab}` : basePath}`;
  try {
    const html = await fetchHtmlData(url, {
      params: { hl: language, gl: region },
      headers: {
        "user-agent": UserAgent,
        accept: "text/html",
        "accept-language": `${language}-${region}`,
      },
    });

    const match =
      html.match(/(?:var ytInitialData|window\["ytInitialData"\])\s*=\s*({.*?});\s*<\/script>/s) ??
      html.match(/ytInitialData\s*=\s*({.*?});/s);

    if (!match?.[1]) {
      throw new YtSearchError(
        "PARSE_ERROR",
        "Unable to parse YouTube channel page data. The channel may be unavailable or YouTube may have changed its page structure.",
        { channel, url }
      );
    }

    const initialData = JSON.parse(match[1]);
    const metadata = initialData?.metadata?.channelMetadataRenderer;
    const header =
      initialData?.header?.c4TabbedHeaderRenderer ??
      initialData?.header?.pageHeaderRenderer ??
      initialData?.header?.pageHeaderViewModel;

    if (!metadata && !header) {
      throw new YtSearchError("YOUTUBE_ERROR", "YouTube channel was not found or is unavailable.", {
        channel,
        url,
      });
    }

    return { initialData, metadata: metadata ?? {}, header: header ?? {}, url };
  } catch (error) {
    if (error instanceof YtSearchError) throw error;
    throw new YtSearchError(
      "UNKNOWN",
      `Unexpected error in fetchChannelDataFromYT: ${String(error)}`,
      { channel, url, originalError: error }
    );
  }
};

export { fetchResultDataFromYT, fetchPlayListDataFromYT, fetchVideoDataFromYT, fetchChannelDataFromYT };
