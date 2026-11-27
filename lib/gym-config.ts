/**
 * Central client configuration for FITNESS POINT DUDE.
 * Owner-confirmed public business information. Keep this file as the single
 * source of truth for public contact, schedule, pricing, and services.
 */
export const gym = {
  name: "FITNESS POINT DUDE",
  tagline: "Transform Your Body, Transform Your Life.",
  description:
    "Fitness Point Dude is a gym in Shahbad Dairy, Rohini, Delhi, with training options for weight loss, weight gain, strength, and general fitness goals.",
  brandColors: { background: "#080808", text: "#FFFFFF", accent: "#E50914" },
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "https://fitnesspointdude.com",
  logoUrl: "/fitness-mark.svg", // Existing project gym mark; replace with the official logo if supplied.
  phone: "+919911474644",
  phoneDisplay: "+91 99114 74644",
  alternatePhone: "+919910754644",
  alternatePhoneDisplay: "+91 99107 54644",
  whatsappNumber: "919911474644",
  whatsappUrl: "https://wa.me/919911474644",
  email: "fitnesspointdudeofficial@gmail.com",
  address: "C-14/19, Near Mother Dairy, Shahbad Dairy, Prahladpur, Rohini, Delhi, 110042",
  addressLines: [
    "C-14/19, Near Mother Dairy",
    "Shahbad Dairy, Prahladpur",
    "Rohini, Delhi - 110042",
  ],
  directionsUrl: "https://maps.app.goo.gl/EiVEYcBnqtrH2voVA?g_st=ac",
  mapEmbedUrl: `https://www.google.com/maps?q=${encodeURIComponent("Fitness Point Dude, C-14/19, near Mother Dairy, Shahbad Dairy, Prahladpur, Rohini, Delhi, 110042")}&output=embed`,
  openingHoursStatus: "Weekly schedule confirmed by the gym",
  openingHours: [
    { days: "Morning training", time: "5:00 AM – 10:00 AM" },
    { days: "Special personal training", time: "10:00 AM – 12:00 PM" },
    { days: "Evening training", time: "4:00 PM – 10:00 PM" },
    { days: "Sunday", time: "CLOSED — WEEKLY OFF" },
  ],
  weeklyOff: "Sunday — CLOSED",
  pricingStatus: "Membership plans confirmed by the gym",
  freeTrialStatus: "2 days free trial",
  membershipPlans: [
    { id: "1-month", name: "1 Month", duration: "1 month", months: 1, price: 999, bonusMonths: 0, description: "One month of membership." },
    { id: "3-month", name: "3 Months", duration: "3 months", months: 3, price: 2999, bonusMonths: 0, description: "Three months of membership." },
    { id: "6-month", name: "6 Months", duration: "8 months total", months: 8, price: 3999, bonusMonths: 2, description: "Six paid months plus 2 bonus months free." },
    { id: "12-month", name: "1 Year", duration: "15 months total", months: 15, price: 7999, bonusMonths: 3, description: "Twelve paid months plus 3 bonus months free." },
  ],
  // All existing facilities are approved and confirmed by the gym owner.
  facilitiesStatus: "All 10 facilities confirmed by the gym owner",
  facilities: [
    { name: "Cardio Equipment", description: "Cardio equipment for endurance-focused sessions." },
    { name: "Weight Training Equipment", description: "Equipment for structured resistance training." },
    { name: "Dumbbells and Barbells", description: "Free weights for a range of strength exercises." },
    { name: "Strength Training Machines", description: "Machine-based options for strength work." },
    { name: "Personal Training", description: "One-to-one coaching, subject to availability." },
    { name: "Functional Training", description: "Movement-focused training for everyday strength." },
    { name: "Free Weight Training", description: "Space for free-weight exercise and practice." },
    { name: "Fitness Assessment", description: "An opportunity to discuss starting points and goals." },
    { name: "Workout Guidance", description: "Guidance to help plan a workout routine." },
    { name: "Body Transformation Guidance", description: "Support for working toward personal fitness goals." },
  ],
  services: [
    { name: "Free Consultation", description: "Discuss your goals and next steps with the gym team." },
    { name: "Free Diet & Nutrition Plan", description: "Ask the team for guidance to support your training goals." },
    { name: "2 Days Free Trial", description: "Try the gym for two days; contact the team to arrange your visit." },
    { name: "Group Exercise", description: "Join group exercise sessions at the gym." },
    { name: "Personal Training with Trainer", description: "Ask the team about one-to-one training availability." },
    { name: "Weight Gain and Weight Loss Training", description: "Training options can support weight gain and weight loss goals." },
    { name: "Hygiene and Cleanliness", description: "A clean training environment for your gym routine." },
    { name: "High Intensity Workout", description: "Ask the team about high-intensity workout options." },
    { name: "Cardio Workout", description: "Cardio training options to support endurance and movement." },
    { name: "Strength & Powerlifting Training", description: "Develop strength, refine proper lifting technique, and train for powerlifting with guidance from the gym team." },
  ],
  programs: [
    { name: "Weight Loss Program", description: "Training options that can support a weight-loss goal." },
    { name: "Weight Gain Program", description: "Training options that can support a weight-gain goal." },
    { name: "Muscle Building Program", description: "Resistance training focused on muscle building." },
    { name: "Strength Training", description: "Build strength through progressive training." },
    { name: "Cardio Training", description: "Cardio sessions centered on endurance and movement." },
    { name: "Personal Training", description: "Ask the team about one-to-one coaching availability." },
    { name: "Body Transformation Program", description: "Discuss a training approach for your goals." },
    { name: "Beginner Fitness Program", description: "A place to start building a fitness routine." },
    { name: "Advanced Fitness Training", description: "Training options for experienced gym members." },
    { name: "General Fitness and Conditioning", description: "Training for general fitness and conditioning." },
  ],
  trainers: [
    {
      name: "Sonu Bhatia",
      photo: "/images/gym-trainer-sonu.jpg",
      experience: "5+ Years Experience",
      expertise: ["Chest Training", "Back Training", "Deadlift & Strength Training", "Workout Guidance"],
      achievements: ["7 Gold Medals in Powerlifting", "5 Silver Medals in Powerlifting", "3 Bronze Medals in Powerlifting", "3rd Place in Bodybuilding", "Guest of Honour Award"],
    },
  ],
  social: {
    instagram: "https://www.instagram.com/fitness_point_dude?lqvp=OHVqMG0tNjFsa3I0",
  },
} as const;

export type MembershipPlan = (typeof gym.membershipPlans)[number];

export function whatsappHref(message: string): string {
  return `${gym.whatsappUrl}?text=${encodeURIComponent(message)}`;
}

export const whatsappMessages = {
  general: "Hello Fitness Point Dude! I want to know more about your gym and fitness services.",
  membership: "Hello Fitness Point Dude! I am interested in your membership plans. Please share more details.",
  freeTrial: "Hello Fitness Point Dude! I would like to enquire about a free trial session.",
  plan: (planName: string) => `Hello Fitness Point Dude! I am interested in the ${planName} Membership.`,
  program: (programName: string) => `Hello Fitness Point Dude Team!

I am interested in learning more about your fitness programs.

Program Name: ${programName}

I would like to know more about this program, including:

1. Complete program details.
2. Training process and schedule.
3. Membership fees and available packages.
4. Personal trainer guidance and support.
5. Enrollment process and how to get started.

Please share the complete details and guide me through the joining process.

Thank you!
Looking forward to hearing from you.

Best regards`,
} as const;
