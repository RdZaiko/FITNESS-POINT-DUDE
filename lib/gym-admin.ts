import "server-only";

import { createClient } from "@/lib/supabase/server";

export async function getGymAdmin() {
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return null;

    const { data: admin, error } = await supabase
      .from("gym_admins")
      .select("user_id")
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (error || !admin) return null;
    return { supabase, user: authData.user };
  } catch {
    return null;
  }
}
