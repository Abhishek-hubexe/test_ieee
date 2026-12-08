/**
 * ============================================================================
 * VULCAN '26 — CENTRAL DEFAULT CONFIGURATION
 * ============================================================================
 * Every text, event, schedule entry, speaker, intro card, and link below
 * can be dynamically overridden from the organizer control portal without
 * modifying code.
 * ============================================================================
 */

window.DEFAULT_SITE_CONFIG = {
  site: {
    brandCode: "IEEE",
    logoLetter: "V",
    eventName: "VULCAN '26",
    collegeName: "Department of Computer Science & Engineering · IEEE Student Branch",
    location: "Central Tech Auditorium & Innovation Block",
    datesLabel: "DEC 11–12, 2026",
    targetIsoDate: "2026-12-11T09:00:00+05:30",
    countdownDisplay: "DEC 11, 2026 · 09:00 IST",
    tagline: "WHERE INNOVATION MEETS THE FUTURE",
    pageTitle: "VULCAN '26 — The Future Is Built By Innovators",
    contactEmail: "contact@vulcan26.org",
    copyright: "© 2026 VULCAN '26 Technical Symposium · IEEE Student Branch. All rights reserved.",
  },

  navigation: {
    homeLabel: "Home",
    galleryLabel: "Gallery",
    contactLabel: "Contact",
    registerLabel: "Register Now",
    homeTarget: "#home",
    galleryTarget: "#gallery",
    contactTarget: "#contact",
    registerTarget: "#register",
  },

  intro: {
    presentsText: "PRESENTS",
    mainTagline: "WHERE INNOVATION MEETS THE FUTURE",
    cards: [
      {
        category: "01 // DISCOVERY",
        discipline: "SYSTEMS & RESEARCH",
        title: "INNOVATION",
        tagline: "Breaking conventional blueprints to forge tomorrow's machines.",
        illustration: "chip",
      },
      {
        category: "02 // INFRASTRUCTURE",
        discipline: "AI & DISTRIBUTED COMPUTE",
        title: "TECHNOLOGY",
        tagline: "Precision architecture carved in silicon, light, and code.",
        illustration: "satellite",
      },
      {
        category: "03 // SYNTHESIS",
        discipline: "DESIGN & INTERACTION",
        title: "CREATIVITY",
        tagline: "Where brutalist engineering meets expressive kinetic craft.",
        illustration: "waveform",
      },
      {
        category: "04 // EXECUTION",
        discipline: "HARDWARE & ROBOTICS",
        title: "ENGINEERING",
        tagline: "Autonomous prototypes tested under relentless real-world pressure.",
        illustration: "robot",
      },
      {
        category: "05 // CONVERGENCE",
        discipline: "SYMPOSIUM EDITION IV",
        title: "THE FUTURE STARTS HERE",
        tagline: "Two days. Eight arenas. Zero compromises.",
        illustration: "terminal",
      },
    ],
  },

  hero: {
    kicker: "EDITION IV // CINEMATIC TECHNICAL CONVERGENCE",
    headline: "THE FUTURE BELONGS TO THOSE WHO CREATE IT.",
    description:
      "Discover technology, challenge conventional thinking, connect with innovators, and turn your ideas into reality.",
    primaryCta: "EXPLORE THE EVENT",
    secondaryCta: "REGISTER NOW",
  },

  infoStrip: {
    statusLabel: "REGISTRATION OPEN",
    categoryLabel: "NATIONAL TECHNICAL SYMPOSIUM",
    countdownTag: "EDITION IV // LIVE SIGNAL",
  },

  about: {
    eyebrow: "01 // MANIFESTO",
    heading: "NOT JUST AN EVENT. A MOVEMENT.",
    lead:
      "VULCAN '26 is a full-spectrum engineering chronicle inspired by the Roman forge—where raw concepts are hammered into working systems through competition, mentorship, and hands-on craft.",
    vision:
      "Designed for builders who reject passive lectures, every arena pushes students to architect real hardware, optimize algorithms under pressure, and collaborate across disciplines.",
    highlights: [
      {
        index: "01",
        title: "PURPOSE & VISION",
        text: "Bridge classroom theory with production-grade systems engineering, embedded robotics, and applied artificial intelligence.",
      },
      {
        index: "02",
        title: "STUDENT OPPORTUNITY",
        text: "Direct critique from principal architects, hardware prototyping benches, and recognition across eight technical disciplines.",
      },
      {
        index: "03",
        title: "TEAMWORK & CRAFT",
        text: "Multidisciplinary squads collaborate in live sprints, learning debugging forensics, rapid deployment, and technical storytelling.",
      },
    ],
  },

  whyParticipate: [
    {
      index: "01",
      title: "LEARN",
      subtitle: "Explore New Technologies",
      text: "Dive deep into deterministic AI, embedded silicon, robotics firmware, and systems architecture with hands-on sessions.",
      illustration: "chip",
    },
    {
      index: "02",
      title: "BUILD",
      subtitle: "Turn Ideas Into Practical Projects",
      text: "Move beyond slide decks with hardware benches, live sandboxes, and 24-hour engineering build sprints.",
      illustration: "terminal",
    },
    {
      index: "03",
      title: "COMPETE",
      subtitle: "Test Your Technical Abilities",
      text: "Benchmark your code, circuits, and autonomous bots against top collegiate teams under live stage scoring.",
      illustration: "robot",
    },
    {
      index: "04",
      title: "CONNECT",
      subtitle: "Meet Innovators & Professionals",
      text: "Exchange feedback with industry jury panels, research mentors, faculty advisors, and fellow builders.",
      illustration: "satellite",
    },
  ],

  events: [
    {
      id: "hackathon",
      number: "01",
      category: "Software & Systems",
      title: "Hackathon",
      tagline: "24-Hour Flagship Build Sprint",
      description:
        "Architect, prototype, and pitch a working software or hardware solution to real-world infrastructure challenges in 24 hours.",
      imageUrl: "",
      illustration: "chip",
      dateTime: "Dec 11, 10:30 AM – Dec 12, 10:30 AM",
      venue: "Innovation Hangar A",
      teamSize: "2 – 4 Members",
      prizePool: "₹75,000 + Hardware Kits",
      rules: [
        "Teams must consist of 2 to 4 registered college participants; cross-department squads are encouraged.",
        "All source code, CAD files, and hardware schematics must be authored strictly within the 24-hour build window.",
        "Open-source frameworks and pretrained weights are permitted if declared in the project README.",
        "Every team must push regular commits to a timestamped Git repository shared prior to freeze time.",
        "At least two mid-sprint mentor check-ins are mandatory to qualify for final stage evaluation.",
        "Finalists deliver a 6-minute live working demo followed by 3 minutes of jury Q&A.",
        "Plagiarism or pre-built submissions result in immediate disqualification.",
      ],
    },
    {
      id: "robotics",
      number: "02",
      category: "Autonomous Hardware",
      title: "Robotics",
      tagline: "Line-Follower & Terrain Navigation Arena",
      description:
        "Design and calibrate autonomous bots to conquer sharp switchbacks, dynamic obstacles, and timed arena checkpoints.",
      imageUrl: "",
      illustration: "robot",
      dateTime: "Dec 11, 11:30 AM – 03:30 PM",
      venue: "Robotics Pit · Bay 01",
      teamSize: "2 – 4 Members",
      prizePool: "₹45,000",
      rules: [
        "Maximum chassis footprint is 25cm × 25cm × 20cm with onboard battery supply under 24V DC.",
        "Bots must operate autonomously during runs; wireless manual override triggers a penalty.",
        "Each team receives two timed calibration trials before official qualification heats.",
        "Track obstacles include elevation ramps, broken-line gaps, and inverted contrast zones.",
        "Touching or repositioning a stalled bot during a live heat incurs a +15 second penalty.",
      ],
    },
    {
      id: "artificial-intelligence",
      number: "03",
      category: "Machine Learning",
      title: "Artificial Intelligence",
      tagline: "Applied Inference & Vision Challenge",
      description:
        "Train and quantize compact multimodal models to solve noisy real-time classification and reasoning benchmarks.",
      imageUrl: "",
      illustration: "waveform",
      dateTime: "Dec 11, 01:30 PM – 05:00 PM",
      venue: "Compute Lab 03",
      teamSize: "1 – 3 Members",
      prizePool: "₹40,000",
      rules: [
        "Models must stay within the specified parameter and VRAM envelope for edge inference.",
        "Evaluation measures F1 accuracy, p95 latency, and robustness against adversarial noise splits.",
        "External test-set scraping or hardcoded lookup tables are strictly forbidden.",
        "Reproducible training scripts and inference weights must be archived at submission close.",
      ],
    },
    {
      id: "web-development",
      number: "04",
      category: "Full-Stack Craft",
      title: "Web Development",
      tagline: "Editorial UI & Zero-Latency Architecture",
      description:
        "Craft an accessible, responsive, high-craft web application from a surprise design brief and API spec in 5 hours.",
      imageUrl: "",
      illustration: "terminal",
      dateTime: "Dec 11, 02:00 PM – 07:00 PM",
      venue: "Design Studio C",
      teamSize: "1 – 2 Members",
      prizePool: "₹30,000",
      rules: [
        "Brief and mock API endpoints are unveiled live at 02:00 PM.",
        "Scores evaluate visual originality, semantic accessibility, Lighthouse performance, and responsiveness.",
        "Pre-built commercial templates or copied landing kits are disallowed.",
        "Final deliverables must run cleanly in a standard modern browser with zero console errors.",
      ],
    },
    {
      id: "coding-competition",
      number: "05",
      category: "Algorithms",
      title: "Coding Competition",
      tagline: "Competitive Algorithmic Arena",
      description:
        "Solve progressively harder algorithmic and data-structure problems under strict time and memory limits.",
      imageUrl: "",
      illustration: "terminal",
      dateTime: "Dec 12, 09:30 AM – 12:30 PM",
      venue: "Systems Lab 02",
      teamSize: "1 – 2 Members",
      prizePool: "₹35,000",
      rules: [
        "Supported languages: C++17/20, Python 3, Java 17, and Rust.",
        "Round 1 filters the top 40 contenders into a 90-minute live-scoreboard final.",
        "External internet access and AI code assistants are prohibited on lab terminals.",
        "Rankings break ties by cumulative ICPC-style penalty time.",
      ],
    },
    {
      id: "circuit-design",
      number: "06",
      category: "VLSI & Embedded",
      title: "Circuit Design",
      tagline: "Analog/Digital Logic & PCB Debugging",
      description:
        "Synthesize schematic circuits, diagnose faulty breadboard stages, and hit exact waveform tolerances.",
      imageUrl: "",
      illustration: "chip",
      dateTime: "Dec 12, 10:30 AM – 01:30 PM",
      venue: "Electronics Lab 04",
      teamSize: "1 – 2 Members",
      prizePool: "₹25,000",
      rules: [
        "Components, oscilloscopes, and bench power supplies are provided at each station.",
        "Round 1 covers SPICE/digital logic simulation; Round 2 tests physical breadboard assembly.",
        "Teams must observe lab ESD and current-limit safety checks before powering rails.",
      ],
    },
    {
      id: "technical-quiz",
      number: "07",
      category: "Systems Trivia",
      title: "Technical Quiz",
      tagline: "Rapid-Fire Computing & Engineering Showdown",
      description:
        "Fast-paced buzzer battle spanning computer architecture, operating systems, networks, and tech history.",
      imageUrl: "",
      illustration: "satellite",
      dateTime: "Dec 12, 02:00 PM – 03:45 PM",
      venue: "Main Auditorium",
      teamSize: "2 Members",
      prizePool: "₹20,000",
      rules: [
        "Teams must comprise exactly 2 members carrying valid student ID cards.",
        "Electronic devices must remain switched off throughout prelims and stage finals.",
        "Top 6 teams from the written qualifier advance to the live buzzer stage.",
        "Negative marking applies on buzzer and pounce rounds.",
      ],
    },
    {
      id: "project-exhibition",
      number: "08",
      category: "Prototype Showcase",
      title: "Project Exhibition",
      tagline: "Hardware & Applied Research Expo",
      description:
        "Present working robotics, IoT, embedded systems, or AI prototypes to industry evaluators and fellow attendees.",
      imageUrl: "",
      illustration: "robot",
      dateTime: "Dec 12, 10:00 AM – 03:00 PM",
      venue: "Atrium Expo Floor",
      teamSize: "1 – 4 Members",
      prizePool: "₹45,000 + Incubation Fast-Track",
      rules: [
        "A live functional prototype is mandatory; slide-only concepts are ineligible.",
        "Booth setup begins at 08:45 AM with mandatory electrical safety sign-off.",
        "Teams must display an A2 technical architecture poster summarizing design and benchmarks.",
      ],
    },
  ],

  schedule: [
    {
      number: "01",
      day: "day1",
      dayLabel: "DAY 01 · DEC 11",
      time: "09:00 AM – 09:45 AM",
      category: "Ceremony",
      title: "Opening Ceremony & Theme Unveiling",
      location: "Main Auditorium",
      description: "Check-in, IEEE branch welcome, cinematic keynote reel, and official track kickoff.",
    },
    {
      number: "02",
      day: "day1",
      dayLabel: "DAY 01 · DEC 11",
      time: "09:45 AM – 10:30 AM",
      category: "Keynote",
      title: "Keynote Session: Deterministic Edge Systems",
      location: "Main Auditorium",
      description: "Exploring fault-tolerant distributed computing and sub-millisecond hardware telemetry.",
    },
    {
      number: "03",
      day: "day1",
      dayLabel: "DAY 01 · DEC 11",
      time: "10:30 AM – 07:00 PM",
      category: "Competition",
      title: "Competitions: Hackathon, Robotics, AI & Web Dev",
      location: "Hangar A · Bay 01 · Compute Lab · Studio C",
      description: "Flagship 24-hour Hackathon begins alongside Robotics heats, AI Inference, and Web Craft.",
    },
    {
      number: "04",
      day: "day1",
      dayLabel: "DAY 01 · DEC 11",
      time: "03:00 PM – 04:30 PM",
      category: "Workshop",
      title: "Workshop: Embedded Firmware & Silicon Diagnostics",
      location: "Workshop Studio B",
      description: "Hands-on microcontroller profiling, sensor fusion, and real-time memory budgeting.",
    },
    {
      number: "05",
      day: "day2",
      dayLabel: "DAY 02 · DEC 12",
      time: "09:30 AM – 01:30 PM",
      category: "Competition",
      title: "Coding Competition, Circuit Design & Expo Floor",
      location: "Systems Lab 02 · Electronics Lab · Atrium",
      description: "Algorithmic finals, live circuit synthesis, and continuous hardware prototype demonstrations.",
    },
    {
      number: "06",
      day: "day2",
      dayLabel: "DAY 02 · DEC 12",
      time: "02:00 PM – 04:15 PM",
      category: "Presentation",
      title: "Technical Presentations & Quiz Stage Finals",
      location: "Main Auditorium",
      description: "Hackathon finalists deliver 6-minute live architecture demos followed by the Quiz finals.",
    },
    {
      number: "07",
      day: "day2",
      dayLabel: "DAY 02 · DEC 12",
      time: "04:30 PM – 05:15 PM",
      category: "Ceremony",
      title: "Prize Distribution & Honors",
      location: "Main Auditorium",
      description: "Awarding winners across all eight technical disciplines and special jury citations.",
    },
    {
      number: "08",
      day: "day2",
      dayLabel: "DAY 02 · DEC 12",
      time: "05:15 PM – 06:00 PM",
      category: "Ceremony",
      title: "Closing Ceremony & Builder Archive",
      location: "Main Auditorium & Atrium",
      description: "Closing address, group archive capture, and networking with mentors and guests.",
    },
  ],

  video: {
    eyebrow: "05 // COMMON ARCHIVE NEXUS",
    heading: "IMAGES & CINEMA ARCHIVE",
    title: "VULCAN '26 — Official Symposium Film",
    description:
      "One shared transmission anchor splitting cleanly into dedicated Photography Stills & Cinema Reels sections—locked crisp with zero distortion.",
    videoUrl: "",
    aspectRatio: "auto",
    durationSeconds: 30,
    chapters: [
      { time: 0, label: "Opening Reel" },
      { time: 8, label: "24H Hackathon Floor" },
      { time: 16, label: "Robotics & Circuit Labs" },
      { time: 24, label: "Awards & Finale" },
    ],
  },

  people: {
    chiefGuests: [
      {
        name: "Dr. R. Subramanian",
        designation: "Keynote Dignitary · Chief Guest",
        bio: "Keynote address on deterministic systems, open hardware, and student engineering initiatives.",
        imageUrl: "",
      },
    ],
    speakers: [
      {
        name: "Ananya Deshmukh",
        designation: "Principal Systems Architect",
        bio: "Session lead for Distributed Edge Systems & Silicon Telemetry.",
        imageUrl: "",
      },
      {
        name: "Karthik Krishnan",
        designation: "Robotics & Autonomy Lead",
        bio: "Hands-on workshop director covering embedded real-time control loops.",
        imageUrl: "",
      },
    ],
    judges: [
      {
        name: "Prof. Meenakshi Iyer",
        designation: "Hardware & Prototyping Evaluator",
        bio: "Evaluates architecture originality, live bench execution, and reliability.",
        imageUrl: "",
      },
    ],
    mentors: [
      {
        name: "Rohan Kulkarni",
        designation: "Full-Stack & AI Floor Mentor",
        bio: "Guides Hackathon and AI Inference squads through 24-hour sprint checkpoints.",
        imageUrl: "",
      },
    ],
  },

  sponsors: [],

  banner: {
    eyebrow: "07 // TRANSMISSION CLOSING",
    heading: "READY TO MAKE YOUR MARK?",
    description: "Your ideas deserve a bigger stage. Be part of the experience.",
    ctaLabel: "REGISTER NOW",
    ctaUrl: "#register",
  },

  gallery: {
    eyebrow: "ARCHIVE REEL // VISUAL CHRONICLES",
    heading: "THE MOMENTS THAT DEFINE US.",
    subtext:
      "Every innovation has a story. Explore the moments, people, projects and experiences that make this event unforgettable.",
    items: [],
    videos: [],
  },

  contact: {
    eyebrow: "TRANSMISSION DESK // DIRECT LINE",
    heading: "LET'S START A CONVERSATION.",
    subtext: "Have a question, an idea, or need assistance? We'd love to hear from you.",
    receivingEmail: "contact@vulcan26.org",
    address: "Central Tech Auditorium & Innovation Block, Engineering Campus",
    mapEmbedUrl: "",
    googleMapsUrl: "",
    desks: [
      {
        deskTitle: "GENERAL ENQUIRIES",
        name: "Faculty & Student Coordination Desk",
        designation: "Symposium General Desk",
        email: "contact@vulcan26.org",
        phone: "+91 00000 00001",
      },
      {
        deskTitle: "EVENT COORDINATION",
        name: "Technical Events Coordination Team",
        designation: "Competitions & Floor Ops",
        email: "events@vulcan26.org",
        phone: "+91 00000 00002",
      },
      {
        deskTitle: "REGISTRATION SUPPORT",
        name: "Pass & Check-In Desk",
        designation: "Team & QR Pass Queries",
        email: "register@vulcan26.org",
        phone: "+91 00000 00003",
      },
      {
        deskTitle: "TECHNICAL SUPPORT",
        name: "Systems & Infrastructure Desk",
        designation: "Labs, Hardware & Web Ops",
        email: "tech@vulcan26.org",
        phone: "+91 00000 00004",
      },
    ],
  },

  signal: {
    enabled: true,
    title: "THE EVENT SIGNAL",
    nodes: [
      { code: "SIGNAL 01", label: "DISCOVER", target: "about", page: "home" },
      { code: "SIGNAL 02", label: "INNOVATE", target: "events", page: "home" },
      { code: "SIGNAL 03", label: "COMPETE", target: "schedule", page: "home" },
      { code: "SIGNAL 04", label: "CONNECT", target: "gallery", page: "gallery" },
    ],
  },

  footer: {
    shortDescription: "",
  },
};
