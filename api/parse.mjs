import handler from '../netlify/functions/parse.mjs';
export const POST = request => handler(request);
