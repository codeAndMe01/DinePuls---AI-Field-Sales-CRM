import handler from '../netlify/functions/session.mjs';
export const GET = request => handler(request);
export const POST = request => handler(request);
