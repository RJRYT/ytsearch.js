const {
  parseChannelAbout,
  parseChannelVideos,
  parseChannelPlaylists,
} = require("../dist/main.js");

describe("channel tab parsers", () => {
  it("normalizes public About metadata and unwraps YouTube external links", () => {
    const result = parseChannelAbout({
      initialData: {
        contents: {
          aboutChannelRenderer: {
            metadata: {
              aboutChannelViewModel: {
                channelId: "UCHbfnbCUy3eKoIDmln6jnnw",
                canonicalChannelUrl: "http://www.youtube.com/@GameFluxer",
                description: "Channel description",
                country: "India",
                subscriberCountText: "3.3k subscribers",
                viewCountText: "406,666 views",
                videoCountText: "137 videos",
                joinedDateText: { content: "Joined 4 May 2019" },
                links: [{
                  channelExternalLinkViewModel: {
                    title: { content: "Instagram" },
                    link: {
                      content: "instagram.com/gamefluxer",
                      commandRuns: [{ onTap: { innertubeCommand: {
                        commandMetadata: { webCommandMetadata: {
                          url: "https://www.youtube.com/redirect?q=https%3A%2F%2Finstagram.com%2Fgamefluxer",
                        } },
                      } } }],
                    },
                  },
                }],
              },
            },
          },
        },
      },
    });

    expect(result).toMatchObject({
      id: "UCHbfnbCUy3eKoIDmln6jnnw",
      url: "https://www.youtube.com/@GameFluxer",
      country: "India",
      joinedDate: "Joined 4 May 2019",
      links: [{ title: "Instagram", url: "https://instagram.com/gamefluxer" }],
    });
  });

  it("parses modern lockup video cards and removes duplicate IDs", () => {
    const card = {
      contentId: "pjWPNRGWVMY",
      contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
      contentImage: {
        thumbnailViewModel: {
          image: { sources: [{ url: "https://i.ytimg.com/vi/pjWPNRGWVMY/hq720.jpg", width: 360, height: 202 }] },
          overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: "4:57" } }] } }],
        },
      },
      metadata: { lockupMetadataViewModel: {
        title: { content: "School management system project" },
        metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [
          { text: { content: "78" }, accessibilityLabel: "78 views" },
          { text: { content: "1 min ago" }, accessibilityLabel: "1 minute ago" },
        ] }] } },
      } },
    };
    const result = parseChannelVideos({ contents: [{ lockupViewModel: card }, { lockupViewModel: card }] });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "pjWPNRGWVMY",
      title: "School management system project",
      duration: "4:57",
      durationSeconds: 297,
      views: "78 views",
    });
  });

  it("keeps compatibility with legacy videoRenderer and playlistRenderer cards", () => {
    const videos = parseChannelVideos({ contents: [{ videoRenderer: {
      videoId: "dQw4w9WgXcQ",
      title: { runs: [{ text: "Legacy video" }] },
      thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", width: 480, height: 360 }] },
      lengthText: { simpleText: "3:32" },
      viewCountText: { simpleText: "1,234 views" },
      publishedTimeText: { simpleText: "2 years ago" },
    } }] });
    expect(videos[0]).toMatchObject({ id: "dQw4w9WgXcQ", title: "Legacy video", duration: "3:32", views: "1,234 views" });

    const playlists = parseChannelPlaylists({ contents: [{ playlistRenderer: {
      playlistId: "PL123456789012345678901234567890",
      title: { simpleText: "Legacy playlist" },
      thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/abc/hqdefault.jpg", width: 480, height: 360 }] },
      videoCountText: { simpleText: "12 videos" },
    } }] });
    expect(playlists[0]).toMatchObject({ id: "PL123456789012345678901234567890", title: "Legacy playlist", videoCount: "12 videos" });
  });

  it("parses modern playlist cards without confusing the preview video ID for the playlist ID", () => {
    const result = parseChannelPlaylists({
      contents: [{ lockupViewModel: {
        contentId: "PLKV6UUh_t1rnlRDtZtbRNm3B3UvytQex0",
        contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST",
        contentImage: { collectionThumbnailViewModel: { primaryThumbnail: { thumbnailViewModel: {
          image: { sources: [{ url: "https://i.ytimg.com/vi/PZZbdhI1ZV0/hqdefault.jpg", width: 480, height: 270 }] },
          overlays: [{ thumbnailOverlayBadgeViewModel: { thumbnailBadges: [{ thumbnailBadgeViewModel: { text: "67 videos" } }] } }],
        } } } },
        metadata: { lockupMetadataViewModel: { title: { content: "Minecraft Cat Adventure Live" } } },
        rendererContext: { commandContext: { onTap: { innertubeCommand: {
          commandMetadata: { webCommandMetadata: { url: "/watch?v=PZZbdhI1ZV0&list=PLKV6UUh_t1rnlRDtZtbRNm3B3UvytQex0" } },
          watchEndpoint: { videoId: "PZZbdhI1ZV0", playlistId: "PLKV6UUh_t1rnlRDtZtbRNm3B3UvytQex0" },
        } } } },
      } }],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "PLKV6UUh_t1rnlRDtZtbRNm3B3UvytQex0",
      title: "Minecraft Cat Adventure Live",
      videoCount: "67 videos",
    });
  });
});
