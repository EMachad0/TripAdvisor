// The embed glue of the place and area pages (apps/web/embed: no build step, outside the lint gate), served at /embed/*
// and listed by the offline manifest.
import css from '../../../embed/place.css?raw';
import js from '../../../embed/place.js?raw';

export const EMBED_FILES: Readonly<Record<string, { body: string; type: string }>> = {
	'place.css': { body: css, type: 'text/css; charset=utf-8' },
	'place.js': { body: js, type: 'text/javascript; charset=utf-8' },
};
