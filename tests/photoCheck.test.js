import test from "node:test";
import assert from "node:assert/strict";
import { checkUploadedPhoto, photoKind } from "../server/photoCheck.js";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const webp = new Uint8Array([...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WEBPVP8 ")]);

test("photoKind knows real JPEG, PNG and WebP pictures", () => {
  assert.equal(photoKind(jpeg), "jpg");
  assert.equal(photoKind(png), "png");
  assert.equal(photoKind(webp), "webp");
});

test("photoKind refuses anything else", () => {
  assert.equal(photoKind(Buffer.from("<html><script>alert(1)</script>")), null);
  assert.equal(photoKind(Buffer.from("MZ\x90\x00")), null); // a Windows program
  assert.equal(photoKind(Buffer.from("%PDF-1.7")), null);
  assert.equal(photoKind(Buffer.from("RIFF1234WAVE")), null); // sound, not WebP
  assert.equal(photoKind(new Uint8Array([0xff, 0xd8])), null);
  assert.equal(photoKind(new Uint8Array()), null);
  assert.equal(photoKind(null), null);
});

function fakeStorage(bytes) {
  const removed = [];
  const supabase = {
    storage: {
      from: () => ({
        download: async () => ({ data: new Blob([bytes]), error: null }),
        remove: async (paths) => {
          removed.push(...paths);
          return { error: null };
        },
      }),
    },
  };
  return { supabase, removed };
}

test("checkUploadedPhoto keeps a real photo", async () => {
  const { supabase, removed } = fakeStorage(jpeg);
  assert.equal(await checkUploadedPhoto(supabase, "rider-documents", "a/selfie-b.jpg"), true);
  assert.deepEqual(removed, []);
});

test("checkUploadedPhoto deletes a file that isn't a photo", async () => {
  const { supabase, removed } = fakeStorage(Buffer.from("<html>not a photo</html>"));
  assert.equal(await checkUploadedPhoto(supabase, "rider-documents", "a/selfie-b.jpg"), false);
  assert.deepEqual(removed, ["a/selfie-b.jpg"]);
});

test("checkUploadedPhoto deletes a file over 5 MB", async () => {
  const big = new Uint8Array(5 * 1024 * 1024 + 1);
  big.set(jpeg);
  const { supabase, removed } = fakeStorage(big);
  assert.equal(await checkUploadedPhoto(supabase, "errand-receipts", "a/b.jpg"), false);
  assert.deepEqual(removed, ["a/b.jpg"]);
});
