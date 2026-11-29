import axios, { AxiosError } from "axios";
import http from "node:http";
import https from "node:https";
import { handleAxiosError } from "./errors";

const customTransport = {
  request(options: https.RequestOptions, callback?: (res: any) => void) {
    const client = options.protocol === "http:" ? http : https;
    return client.request(
      {
        ...options,
        maxHeaderSize: 131072,
      },
      callback
    );
  },
};

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

const RETRIABLE_STATUSES = [302, 403, 429, 500, 502, 503, 504];

/**
 * Fetches raw HTML data from YouTube using a GET request.
 *
 * @param url - The YouTube page URL to fetch.
 * @param config - Axios configuration to include in the request.
 * @returns A promise that resolves to the raw HTML response data.
 * @throws {YtSearchError} Throws a standardized error if the request fails
 *         due to network issues, rate limiting, or YouTube being unavailable.
 */
export async function fetchHtmlData(
  url: string,
  config: Record<string, any>
): Promise<any> {
  const maxRetries = 5;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await axios.get(url, {
        ...config,
        transport: customTransport,
      });
      return res.data;
    } catch (err) {
      if (
        err instanceof AxiosError &&
        err.response?.status &&
        RETRIABLE_STATUSES.includes(err.response.status) &&
        attempt < maxRetries
      ) {
        const backoffMs = 2000 * Math.pow(2, attempt);
        await sleep(backoffMs);
        continue;
      }
      handleAxiosError(err, { url, config });
    }
  }
  return undefined;
}

/**
 * Fetches and parses API data from YouTube using a POST request.
 *
 * @param url - The YouTube API endpoint URL.
 * @param body - The request payload to send in the POST body.
 * @param config - Additional Axios configuration (headers, params, etc.).
 * @returns A promise that resolves to the parsed response data.
 * @throws {YtSearchError} Throws a standardized error if the request fails
 *         due to network issues, rate limiting, or YouTube being unavailable.
 */
export async function fetchApiData(
  url: string,
  body: Record<string, any>,
  config: Record<string, any>
): Promise<any> {
  try {
    const res = await axios.post(url, body, config);
    return res.data;
  } catch (err) {
    handleAxiosError(err, { url, body, config });
  }
}
