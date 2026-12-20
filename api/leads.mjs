import handler from '../netlify/functions/leads.mjs';
export const GET = request => handler(request);
export const POST = request => handler(request);
