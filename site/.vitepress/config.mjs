import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';

// The pages live outside this package, so imports made from them would not
// find its node_modules: resolve vue (and vue/server-renderer) here.
const modules = fileURLToPath(new URL('../node_modules/', import.meta.url));

// The SAFBox documentation and start page. The pages are the Markdown in
// docs/; this directory only holds the site's configuration and theme.
export default defineConfig({
  vite: {
    resolve: {
      alias: [{ find: /^vue(\/.*)?$/, replacement: `${modules}vue$1` }],
    },
  },
  srcDir: '../docs',
  // The ADR and the owner's notes (research, spikes, upstream drafts) are
  // not part of the site the box serves.
  srcExclude: ['adrs/**', 'research/**', 'spikes/**', 'upstream/**'],
  title: 'SAFBox',
  description: 'The MITRE Security Automation Framework in a box',
  lang: 'en-US',
  head: [['link', { rel: 'icon', href: '/saf-logo.svg' }]],
  themeConfig: {
    logo: '/saf-logo.svg',
    nav: [
      { text: 'Logins', link: '/guides/logins' },
      { text: 'Guides', link: '/guides/proxmox/build' },
      { text: 'Reference', link: '/reference/services' },
      { text: 'saf.mitre.org', link: 'https://saf.mitre.org' },
    ],
    sidebar: [
      { text: 'Welcome', link: '/' },
      {
        text: 'Use the box',
        items: [
          { text: 'Logins', link: '/guides/logins' },
          { text: 'Reaching the box from another machine', link: '/guides/reach-the-box' },
          { text: 'Adding a user', link: '/guides/add-a-user' },
          { text: 'Push data to Heimdall over the API', link: '/guides/push-to-heimdall' },
          { text: 'Scanning a host', link: '/guides/scan-a-host' },
          { text: 'Your own certificates', link: '/guides/own-certificates' },
          { text: 'Trusting your CAs', link: '/guides/trust-your-cas' },
        ],
      },
      {
        text: 'Get a box running',
        items: [
          { text: 'Building SAFBox on Proxmox VE', link: '/guides/proxmox/build' },
          { text: 'Deploying a clone', link: '/guides/deploy-a-clone' },
          { text: 'Reaching the console (SPICE)', link: '/guides/proxmox/desktop' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Services on the box', link: '/reference/services' },
          { text: 'Accounts', link: '/reference/accounts' },
          { text: 'Tools on the box', link: '/reference/tools' },
          { text: 'Base image, disk and build host', link: '/reference/platform' },
          { text: 'The appliance layer', link: '/reference/appliance' },
          { text: 'STIG hardening', link: '/reference/hardening' },
          { text: 'How SAFBox is validated', link: '/reference/validation' },
          { text: 'Troubleshooting', link: '/reference/troubleshooting' },
        ],
      },
      {
        text: 'Maintainers',
        items: [
          { text: 'Developing SAFBox', link: '/reference/development' },
          { text: 'Design notes', link: '/reference/design-notes' },
        ],
      },
    ],
    search: { provider: 'local' },
    outline: [2, 3],
  },
});
