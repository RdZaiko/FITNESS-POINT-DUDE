import { NextResponse } from "next/server";
import { databaseError, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request:Request){
  const {admin,response}=await requireGymAdminResponse(request);if(response||!admin)return response;
  const {data,error}=await admin.supabase.from("gym_fees")
    .select("id,member_id,description,amount,due_date,voided_at,void_reason,member:gym_members(full_name,member_code)")
    .not("voided_at","is",null).order("voided_at",{ascending:false}).limit(100);
  if(error)return databaseError();return NextResponse.json({fees:data??[]});
}
