export type StationId =
  | 'overview'
  | 'experience'
  | 'projects'
  | 'research'
  | 'skills'
  | 'education'
  | 'contact';

export interface Link {
  label: string;
  href: string;
}

export interface Bullet {
  title?: string;
  domain?: string;
  stack?: string;
  text: string;
}

export interface ExperienceItem {
  org: string;
  role: string;
  domain?: string;
  stack?: string;
  location: string;
  start: string;
  end: string;
  bullets: Bullet[];
  links?: Link[];
}

export interface ProjectItem {
  name: string;
  domain: string;
  stack: string;
  text: string;
}

export interface Publication {
  title: string;
  venue: string;
  status: string;
  stack: string;
  text: string;
}

export interface SkillGroup {
  group: string;
  items: string[];
}

export const stationMeta: Record<StationId, { label: string; icon: string }> = {
  overview: { label: 'Overview', icon: '\u25ce' },
  experience: { label: 'Experience', icon: '\u2699' },
  projects: { label: 'Projects', icon: '\u25a3' },
  research: { label: 'Research', icon: '\u2211' },
  skills: { label: 'Skills', icon: '\u25c6' },
  education: { label: 'Education', icon: '\u2726' },
  contact: { label: 'Contact', icon: '\u2709' },
};

export const stationOrder: StationId[] = [
  'overview',
  'experience',
  'projects',
  'research',
  'skills',
  'education',
  'contact',
];

export const resume = {
  name: 'Rishik Yalamanchili',
  title: 'B.Tech (Honours) in Information and Communication Technology with Minor in Robotics and Autonomous Systems',
  shortTitle: 'ICT (Hons.) \u00b7 Minor in Robotics & Autonomous Systems',
  email: 'Yalamanchilirishik@gmail.com',
  linkedin: { label: 'linkedin.com/in/Rishik', href: 'https://linkedin.com/in/Rishik' } as Link,
  github: { label: 'github.com/Rishik-Y', href: 'https://github.com/Rishik-Y' } as Link,
  pdfHref: './resume.pdf',
  archiveLinks: [{ label: 'Google Summer of Code documentation (archived site)', href: './GSoC/' }] as Link[],

  highlights: [
    'Research Intern, BSES Research Lab (Aug 2025 \u2013 Present)',
    'SmartMapper (Mobile ORB-SLAM3): Accepted, IEEE APSCON 2027',
    '1st Place, Winter of Code 2025 \u2013 Computer System Programming Track',
    'Google Summer of Code (Waycrate), May 2025 \u2013 August 2025',
  ],

  experience: [
    {
      org: 'BSES Research Lab',
      role: 'Research Intern',
      location: 'Gandhinagar, Gujarat',
      start: 'Aug 2025',
      end: 'Present',
      bullets: [
        {
          title: 'MANTHAN',
          domain: '3D Simulation',
          stack: 'Python, Rust, C++, Panda3D',
          text: 'Built a 3D terrain map editor and physics-based fleet simulator using real elevation and road-network maps (Gevra Coal Mine, Minato Mirai, etc.), with A* routing, 10 Hz MPC control for 50+ vehicle fleets, and real-time pitch, roll, radar, and LiDAR telemetry.',
        },
        {
          title: 'SmartMapper (Mobile ORB-SLAM3)',
          domain: 'Computer Vision',
          stack: 'C++, Java, JNI, OpenGL ES',
          text: 'Engineered an ARCore-independent Android SLAM engine using a dual-thread pipeline and zero-copy JNI bridge for real-time 6-DOF pose tracking and OpenGL 3D point-cloud mapping (Accepted, IEEE APSCON 2027).',
        },
      ],
    },
    {
      org: 'Dhirubhai Ambani University',
      role: 'Teaching Assistant - Computer System Programming',
      domain: 'Academic',
      stack: 'Linux, C++',
      location: 'Gandhinagar, Gujarat',
      start: 'July 2026',
      end: 'Dec 2026',
      bullets: [
        {
          text: 'Mentored undergraduates in Linux/C++ debugging, explained core systems concepts, and graded practical exams.',
        },
      ],
    },
    {
      org: 'Linux Foundation (SONiC)',
      role: 'Network Tooling & Systems Developer',
      domain: 'Networking',
      stack: 'Python, C++, Java, Golang, Lua, Bash',
      location: 'Remote',
      start: 'May 2026',
      end: 'August 2026',
      bullets: [
        {
          text: 'Implemented a Top-N Interface Traffic Visibility feature, utilizing delta-based calculations for real-time, low-overhead throughput monitoring.',
        },
      ],
    },
    {
      org: 'Google Summer of Code (Waycrate)',
      role: 'Systems Developer',
      domain: 'Linux',
      stack: 'Rust, Wayland',
      location: 'Remote',
      start: 'May 2025',
      end: 'August 2025',
      bullets: [
        {
          text: 'Extended remote-desktop protocol support within xdg-desktop-portal-luminous for standardized WebRTC streaming, enabling applications like TeamViewer and AnyDesk to work seamlessly across Wayland compositors, in collaboration with TeamViewer interns.',
        },
      ],
      links: [{ label: 'GSoC documentation (archived site)', href: './GSoC/' }],
    },
  ] as ExperienceItem[],

  projects: [
    {
      name: 'InternMamba',
      domain: 'Computer Vision & Remote Sensing',
      stack: 'PyTorch, CUDA, Detectron2, Mamba',
      text: 'Engineered a hybrid vision architecture coupling FlashInternImage (DCNv4) deformable convolutions with an 8-directional RSMamba-3 state-space bridge and a MaskDINO query decoder, scoring 55.3%+ mIoU on the official LoveDA Earth Observation benchmark (current highest: ~58% mIoU).',
    },
    {
      name: 'AI Diff Reviewer',
      domain: 'Backend Systems',
      stack: 'Go, REST, Concurrency',
      text: 'Built a Go service that asynchronously reviews code diffs through a worker-pool pipeline, streaming live results over Server-Sent Events. Combined a rule-based engine with a pluggable LLM reviewer, hardened against prompt-injection attacks.',
    },
    {
      name: 'Wluma',
      domain: 'Linux',
      stack: 'Rust, GPU (Vulkan), Wayland',
      text: 'Implemented Vulkan API support in wluma to improve overall performance and make brightness detection more efficient. Fixed multiple bugs, including a memory leak, and patched a major crash caused by Hyprland dropping wlroots to maintain compatibility.',
    },
  ] as ProjectItem[],

  publications: [
    {
      title: 'SmartMapper (Mobile ORB-SLAM3)',
      venue: 'IEEE APSCON 2027',
      status: 'Accepted',
      stack: 'C++, Java, JNI, OpenGL ES',
      text: 'ARCore-independent Android SLAM engine using a dual-thread pipeline and zero-copy JNI bridge for real-time 6-DOF pose tracking and OpenGL 3D point-cloud mapping.',
    },
  ] as Publication[],

  researchAffiliation: 'Research Intern, BSES Research Lab, Gandhinagar, Gujarat (Aug 2025 \u2013 Present)',

  skillsNote:
    'The r\u00e9sum\u00e9 has no dedicated skills section; these groups are compiled only from the technology tags listed in the experience and project entries.',
  skills: [
    { group: 'Languages', items: ['Python', 'Rust', 'C++', 'Java', 'Go (Golang)', 'Lua', 'Bash'] },
    { group: 'ML & Computer Vision', items: ['PyTorch', 'CUDA', 'Detectron2', 'Mamba', 'ORB-SLAM3'] },
    { group: 'Graphics & Simulation', items: ['Panda3D', 'OpenGL ES', 'Vulkan', 'LiDAR / radar telemetry', 'A* routing', 'MPC'] },
    { group: 'Systems & Platforms', items: ['Linux', 'Wayland', 'JNI', 'REST', 'Concurrency'] },
    { group: 'Domains', items: ['3D Simulation', 'Computer Vision', 'Remote Sensing', 'Networking', 'Backend Systems'] },
  ] as SkillGroup[],

  education: {
    school: 'Dhirubhai Ambani University (Formerly DAIICT)',
    degree: 'B.Tech. (Honours) in ICT with Minor in Robotics and Autonomous Systems',
    years: '2023 - 2027',
    location: 'Gandhinagar, Gujarat',
    responsibility: {
      title: 'Position of Responsibility',
      role: 'Tech Committee - Core Member',
      dates: 'Aug 2024 - April 2025',
      text: 'Maintained campus servers, shared drives, and internet access control.',
    },
    achievements: [
      '1st Place, Winter of Code 2025 \u2013 Computer System Programming Track',
      'All India Rank 16862 in JEE Mains 2023 (98.66 %ile)',
    ],
  },
};
