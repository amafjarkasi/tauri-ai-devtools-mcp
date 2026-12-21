<template>
   <span v-if="!loading && version" class="version-badge">
      {{ version }}
   </span>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';

const version = ref(''),
      loading = ref(true);

onMounted(async () => {
   try {
      const response = await fetch(
         'https://api.github.com/repos/amafjarkasi/tauri-ai-devtools-mcp/releases/latest'
      );

      if (response.ok) {
         const data = await response.json();

         version.value = data.tag_name || '';
      }
   } catch{
      // Silently fail - version badge just won't show
   } finally {
      loading.value = false;
   }
});
</script>

<style scoped>
.version-badge {
   display: inline-flex;
   align-items: center;
   padding: 1px 7px;
   font-family: var(--vp-font-family-mono);
   font-size: 11px;
   font-weight: 500;
   line-height: 1.5;
   color: var(--vp-c-text-2);
   background-color: var(--vp-c-bg-elv);
   border: 1px solid var(--vp-c-border);
   border-radius: 5px;
   margin-left: 8px;
}
</style>
