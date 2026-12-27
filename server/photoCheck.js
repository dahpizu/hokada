// Uploaded photos (rider selfies, IDs, vehicles, shopping receipts) are sent
// straight to storage, which trusts the "this is a photo" label. Before one
// is saved on an account, the server reads the file's first bytes to make
// sure it really is a JPEG, PNG or WebP picture. Anything else is deleted.

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// "jpg", "png", "webp", or null when the bytes aren't one of those pictures.
export function photoKind(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => b[index] === value)) return "png";
  const text = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  return null;
}

// true: a real photo. false: not one (it has been deleted). Throws when the
// file can't be read, so the caller can say "try again".
export async function checkUploadedPhoto(supabase, bucket, path) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length > 0 && bytes.length <= MAX_PHOTO_BYTES && photoKind(bytes)) return true;
  const { error: removeError } = await supabase.storage.from(bucket).remove([path]);
  if (removeError) console.error("Could not delete a file that isn't a photo:", removeError.message);
  console.warn(`Refused an upload that isn't a photo: ${bucket}/${path.split("/")[0].slice(0, 8)}…`);
  return false;
}
