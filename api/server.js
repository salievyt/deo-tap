import {fetchVercel} from '../platform/vercel-handler.js';
// Vercel's second argument is request context, not application configuration.
export default {fetch(request){return fetchVercel(request);}};
