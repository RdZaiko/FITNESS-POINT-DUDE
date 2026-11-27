-- Restrict direct base-table reads to feedback that is actually public.
-- The administrator policy remains unchanged and continues to use is_gym_admin().
alter policy gym_feedback_public_read_approved
  on public.gym_feedback
  using (status = 'approved' and public_consent = true and is_published = true);