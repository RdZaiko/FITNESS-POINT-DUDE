import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request:Request){
  const {admin,response}=await requireGymAdminResponse(request);if(response||!admin)return response;
  const {data,error}=await admin.supabase.from("gym_workout_scores").select("id,member_id,exercise,score_kg,recorded_on,created_at,member:gym_members(member_code,full_name)").eq("status","pending").order("created_at",{ascending:true}).limit(100);
  if(error)return databaseError();return NextResponse.json({scores:data??[]});
}

export async function PATCH(request:Request){
  const {admin,response}=await requireGymAdminResponse(request);if(response||!admin)return response;
  const parsed=z.object({id:z.string().uuid(),decision:z.enum(["approved","rejected"]),note:z.string().max(500).default("")}).safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return invalidRequest();
  const {data,error}=await admin.supabase.from("gym_workout_scores").update({status:parsed.data.decision,reviewed_by:admin.user.id,reviewed_at:new Date().toISOString(),review_note:parsed.data.note}).eq("id",parsed.data.id).eq("status","pending").select("id").maybeSingle();
  if(error)return databaseError();if(!data)return NextResponse.json({error:"This score was already reviewed or no longer exists."},{status:409});
  return NextResponse.json({success:true});
}
