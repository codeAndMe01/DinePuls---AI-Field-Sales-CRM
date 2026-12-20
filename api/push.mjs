import handler from '../netlify/functions/push.mjs';
export const GET = request => handler(request);
export const POST = request => handler(request);
