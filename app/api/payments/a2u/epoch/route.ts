import { GET as handleEpochGet, POST as handleEpochPost } from "@/app/api/node/epoch-payouts/route";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = handleEpochGet;
export const POST = handleEpochPost;
