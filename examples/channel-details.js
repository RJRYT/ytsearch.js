const { getChannelDetails } = require("../dist/main.js");

(async () => {
  try {
    const channel = await getChannelDetails("@GoogleDevelopers");
    console.log({
      id: channel.id,
      title: channel.title,
      subscribers: channel.subscriberCount,
      videos: channel.videoCount,
      avatar: channel.avatar,
      url: channel.url,
    });
  } catch (error) {
    console.error(error);
  }
})();
