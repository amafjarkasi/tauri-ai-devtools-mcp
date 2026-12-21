import { defineConfig } from 'vitepress';
import llmstxt from 'vitepress-plugin-llms';

// Use /tauri-ai-devtools-mcp/ for GitHub Pages, / for local dev
// eslint-disable-next-line no-process-env
const base = process.env.VITEPRESS_BASE || '/';

const siteUrl = 'https://amafjarkasi.github.io/tauri-ai-devtools-mcp';

const siteDescription =
   'MCP server and Rust bridge plugin for Tauri v2 development, debugging, and UI automation.';

export default defineConfig({
   title: 'Tauri AI DevTools',
   description: siteDescription,
   base,
   cleanUrls: true,
   lastUpdated: true,
   sitemap: {
      hostname: siteUrl,
   },

   head: [
      [ 'link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo-mark.svg` } ],
      [ 'meta', { name: 'theme-color', content: '#0ea5e9' } ],
      [ 'meta', { property: 'og:type', content: 'website' } ],
      [ 'meta', { property: 'og:locale', content: 'en' } ],
      [ 'meta', { property: 'og:site_name', content: 'Tauri AI DevTools' } ],
      [ 'meta', { property: 'og:title', content: 'Tauri AI DevTools' } ],
      [ 'meta', { property: 'og:description', content: siteDescription } ],
      [ 'meta', { property: 'og:url', content: siteUrl } ],
      [ 'meta', { property: 'og:image', content: `${siteUrl}/logo-mark.svg` } ],
      [ 'meta', { name: 'twitter:card', content: 'summary' } ],
      [ 'meta', { name: 'twitter:title', content: 'Tauri AI DevTools' } ],
      [ 'meta', { name: 'twitter:description', content: siteDescription } ],
      [ 'meta', { name: 'robots', content: 'index, follow' } ],
      [ 'link', { rel: 'canonical', href: siteUrl } ],
   ],

   appearance: 'dark',

   vite: {
      plugins: [ llmstxt() ],
   },

   themeConfig: {
      logo: '/logo-mark.svg',

      nav: [
         { text: 'Home', link: '/' },
         { text: 'Features', link: '/guides/features' },
         { text: 'Guides', link: '/guides/getting-started' },
         { text: 'Tools', link: '/api/consolidated-tools' },
         { text: 'Examples', link: '/guides/examples' },
      ],

      sidebar: {
         '/guides/': [
            {
               text: 'Guides',
               items: [
                  { text: 'Getting Started', link: '/guides/getting-started' },
                  { text: 'Features', link: '/guides/features' },
                  { text: 'In-Depth Examples', link: '/guides/examples' },
                  { text: 'Flags, Resources & Hooks', link: '/guides/flags-and-resources' },
                  { text: 'CLI Usage', link: '/guides/cli' },
                  { text: 'Agent Skills', link: '/guides/agent-skills' },
                  { text: 'Claude Code Plugin', link: '/guides/claude-code-plugin' },
                  { text: 'Using Prompts', link: '/guides/prompts' },
                  { text: 'Element Picker', link: '/guides/element-picker' },
               ],
            },
         ],
         '/api/': [
            {
               text: 'API Reference',
               items: [
                  { text: 'Consolidated Tools (12)', link: '/api/consolidated-tools' },
                  { text: 'Legacy Overview (33)', link: '/api/' },
                  { text: 'Prompts (Slash Commands)', link: '/api/prompts' },
                  { text: 'Mobile Development', link: '/api/mobile-development' },
                  { text: 'UI Automation', link: '/api/ui-automation' },
                  { text: 'WebView Interaction', link: '/api/webview-interaction' },
                  { text: 'IPC & Plugin', link: '/api/ipc-plugin' },
                  { text: 'Network, State & Native', link: '/api/network-state-native' },
                  { text: 'Recording & Diagnostics', link: '/api/recording-diagnostics' },
               ],
            },
         ],
      },

      socialLinks: [
         { icon: 'github', link: 'https://github.com/amafjarkasi/tauri-ai-devtools-mcp' },
      ],

      footer: {
         message:
            'Forked from hypothesi/mcp-server-tauri. Not affiliated with or endorsed by The Tauri Programme.',
         copyright: 'MIT Licensed',
      },

      search: {
         provider: 'local',
      },

      editLink: {
         pattern: 'https://github.com/amafjarkasi/tauri-ai-devtools-mcp/edit/main/docs/:path',
         text: 'Edit this page on GitHub',
      },
   },

   markdown: {
      theme: {
         light: 'github-light',
         dark: 'github-dark-default',
      },
      lineNumbers: false,
   },
});
