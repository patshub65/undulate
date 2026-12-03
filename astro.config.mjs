// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import markdoc from '@astrojs/markdoc';
import keystatic from '@keystatic/astro';

// The public site is fully static. Only the Keystatic admin (/keystatic)
// and its API run on demand, as a Cloudflare Worker via the Cloudflare adapter.
// `astro dev` runs without the adapter, in plain Node: Keystatic's local mode writes content files to disk,
// which Cloudflare's dev runtime (workerd) can't do. Builds and `astro preview` use the Cloudflare adapter.
const isDev = process.argv.includes('dev');

export default defineConfig({
  site: process.env.SITE_URL || 'https://undulate.example',
  output: 'static',
  adapter: isDev ? undefined : cloudflare({
    // Images are resized once, at build time, into the static output: no paid image service at runtime.
    imageService: 'compile',
    // The pages read content files from disk while prerendering, which needs Node rather than workerd.
    prerenderEnvironment: 'node',
  }),
  integrations: [react(), markdoc(), keystatic()],
});
