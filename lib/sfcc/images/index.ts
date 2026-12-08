// The Vercel Blob store that holds the demo catalog's product images.
const DEMO_IMAGE_HOST = "3tdbxrntqh5jc1h3.public.blob.vercel-storage.com";

// A hostname, optionally led by `*.` or `**.` to cover subdomains, as an image remote pattern takes it.
const HOSTNAME = /^(\*{1,2}\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

// The hosts product images may load from: the demo catalog's store, and the hosts SFCC_IMAGE_HOSTS lists. An SFCC instance serves images from its own host or its Dynamic Imaging Service host.
export function getSfccImageHosts(value = process.env.SFCC_IMAGE_HOSTS): string[] {
  const hosts = (value ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  for (const host of hosts) {
    if (!HOSTNAME.test(host)) {
      throw new Error(
        `SFCC_IMAGE_HOSTS lists "${host}", which is not a hostname. List hostnames only, separated by commas. See .env.example.`,
      );
    }
  }
  return [...new Set([DEMO_IMAGE_HOST, ...hosts])];
}
