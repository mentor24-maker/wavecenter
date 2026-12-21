import { test } from "node:test";
import assert from "node:assert/strict";
import { lookUpYouTube, WATCH_PAGE_MAX_BYTES } from "./youtubeLookup.ts";

const ID = "jNQXAC9IVRw";
const PAGE = `"videoDetails":{"videoId":"${ID}","shortDescription":"Words"}"publishDate":"2005-04-23T20:31:52-07:00"`;
const OEMBED = JSON.stringify({ title: "Me at the zoo", author_name: "jawed" });

function fake(oembed: () => Response, page: () => Response, asked: string[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push(String(url));
    assert.equal(init?.redirect, "error");
    return String(url).includes("/oembed") ? oembed() : page();
  }) as typeof fetch;
}

test("both answers fill all four, and only YouTube addresses built from the id are asked", async () => {
  const asked: string[] = [];
  const found = await lookUpYouTube(ID, fake(() => new Response(OEMBED), () => new Response(PAGE), asked));
  assert.deepEqual(found, { title: "Me at the zoo", creator: "jawed", description: "Words", date: "2005-04-23" });
  assert.deepEqual(asked.sort(), [
    `https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D${ID}`,
    `https://www.youtube.com/watch?v=${ID}`,
  ]);
});

test("a part refused, broken, too big or unreachable is just missing", async () => {
  const refused = () => new Response("no", { status: 429 });
  assert.deepEqual(await lookUpYouTube(ID, fake(() => new Response(OEMBED), refused)), { title: "Me at the zoo", creator: "jawed" });
  assert.deepEqual(await lookUpYouTube(ID, fake(() => new Response("<html>"), () => new Response(PAGE))), { description: "Words", date: "2005-04-23" });
  const huge = () => new Response(PAGE + " ".repeat(WATCH_PAGE_MAX_BYTES));
  assert.deepEqual(await lookUpYouTube(ID, fake(refused, huge)), {});
  assert.deepEqual(await lookUpYouTube(ID, (async () => { throw new Error("offline"); }) as typeof fetch), {});
});

test("something that is not a video id fetches nothing", async () => {
  const asked: string[] = [];
  assert.deepEqual(await lookUpYouTube("../../etc", fake(() => new Response(""), () => new Response(""), asked)), {});
  assert.deepEqual(asked, []);
});

test("a video YouTube will not show is said to be unavailable; asking too often is not that", async () => {
  const no = (status: number) => () => new Response("no", { status });
  for (const status of [400, 401, 403, 404]) {
    assert.deepEqual(await lookUpYouTube(ID, fake(no(status), no(status))), { unavailable: true }, String(status));
  }
  for (const status of [429, 500]) assert.deepEqual(await lookUpYouTube(ID, fake(no(status), no(status))), {}, String(status));
});

test("a Short is asked about by its /shorts/ address, which is how YouTube gives the tall shape", async () => {
  const asked: string[] = [];
  await lookUpYouTube(ID, fake(() => new Response(OEMBED), () => new Response(PAGE), asked), true);
  assert.deepEqual(asked.sort(), [
    `https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fshorts%2F${ID}`,
    `https://www.youtube.com/watch?v=${ID}`,
  ]);
});
