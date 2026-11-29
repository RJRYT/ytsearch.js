const {
  getChannelDetails,
  getChannelAbout,
  getChannelVideos,
  getChannelPlaylists,
} = require("ytsearch.js");

(async () => {
  const channelId = "@GameFluxer";

  const [details, about, videos, playlists] = await Promise.all([
    getChannelDetails(channelId),
    getChannelAbout(channelId),
    getChannelVideos(channelId),
    getChannelPlaylists(channelId),
  ]);

  console.log("Channel:", details.title, details.url);
  console.log("About:", about.country, about.joinedDate);
  console.log("External links:", about.links);
  console.log("Videos:", videos.map(({ id, title, duration }) => ({ id, title, duration })));
  console.log("Playlists:", playlists.map(({ id, title, videoCount }) => ({ id, title, videoCount })));
})();
