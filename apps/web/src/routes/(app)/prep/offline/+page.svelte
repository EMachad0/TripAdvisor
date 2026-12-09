<script lang="ts">
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import OfflineView from '#lib/features/prep/OfflineView.svelte';

	const app = getAppData();
</script>

<OfflineView
	contentVersion={app.content.version}
	places={app.content.places.length}
	areas={app.content.areas.length}
/>
