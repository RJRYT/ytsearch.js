const { getChannelDetails, YtSearchError } = require("../dist/main.js");

describe("getChannelDetails() API", () => {
  jest.setTimeout(20000);

  it("should reject an empty channel identifier", async () => {
    await expect(getChannelDetails("")).rejects.toBeInstanceOf(YtSearchError);
    await expect(getChannelDetails("")).rejects.toMatchObject({
      code: "INVALID_CHANNEL",
    });
  });

  it("should fetch public details for a channel handle", async () => {
    const channel = await getChannelDetails("@GoogleDevelopers");
    expect(channel).toHaveProperty("id");
    expect(channel).toHaveProperty("title");
    expect(channel).toHaveProperty("description");
    expect(channel).toHaveProperty("avatar");
    expect(channel).toHaveProperty("url");
    expect(channel.url).toContain("youtube.com/");
  });
});
