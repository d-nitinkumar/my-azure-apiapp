import type { DirectoryMember } from "./community.model";
type Job = {
  id: string;
  title: string;
  company: string;
  location: string;
  type: string;
  posted: string;
  description: string;
  tags: string[];
  logo: string;
  applicationUrl: string;
};

const directoryMembers: DirectoryMember[] = [
  { id: "member-1", name: "Amina Okafor", role: "Alumni", location: "Chicago, IL", bio: "Product designer creating more inclusive digital experiences.", graduationYear: 2020, avatarUrl: null, verified: true, latitude: 41.8781, longitude: -87.6298, distance: 2.4, focus: ["Product design", "Mentorship"] },
  { id: "member-2", name: "Ethan Chen", role: "Scholar", location: "Boston, MA", bio: "Computer science student exploring responsible AI and education.", graduationYear: 2027, avatarUrl: null, verified: true, latitude: 42.3601, longitude: -71.0589, distance: 4.8, focus: ["AI & ethics", "Education"] },
  { id: "member-3", name: "Sofia Martinez", role: "Alumni", location: "Austin, TX", bio: "Community organizer helping first-generation students find their voice.", graduationYear: 2018, avatarUrl: null, verified: true, latitude: 30.2672, longitude: -97.7431, distance: 8.1, focus: ["Community", "Public policy"] },
  { id: "member-4", name: "Jordan Williams", role: "Student", location: "Atlanta, GA", bio: "Biology major, amateur baker, and future public health advocate.", graduationYear: 2028, avatarUrl: null, verified: false, latitude: 33.749, longitude: -84.388, distance: 10.6, focus: ["Public health", "Research"] },
  { id: "member-5", name: "Priya Shah", role: "Community partner", location: "New York, NY", bio: "Building bridges between mission-driven organizations and emerging talent.", graduationYear: 2015, avatarUrl: null, verified: true, latitude: 40.7128, longitude: -74.006, distance: 12.3, focus: ["Partnerships", "Talent"] },
  { id: "member-6", name: "Marcus Green", role: "Alumni", location: "Seattle, WA", bio: "Operations leader who enjoys making complex systems feel simple.", graduationYear: 2012, avatarUrl: null, verified: true, latitude: 47.6062, longitude: -122.3321, distance: 18.7, focus: ["Operations", "Leadership"] },
  { id: "member-7", name: "Leila Haddad", role: "Scholar", location: "Denver, CO", bio: "Climate researcher interested in data, cities, and resilient futures.", graduationYear: 2026, avatarUrl: null, verified: true, latitude: 39.7392, longitude: -104.9903, distance: 22.4, focus: ["Climate", "Data"] },
  { id: "member-8", name: "Noah Brooks", role: "Student", location: "Washington, DC", bio: "Journalism student telling stories that make civic life more human.", graduationYear: 2027, avatarUrl: null, verified: false, latitude: 38.9072, longitude: -77.0369, distance: 24.9, focus: ["Journalism", "Civic life"] },
];

const jobs: Job[] = [
  { id: "job-1", title: "Associate Product Designer", company: "Northstar Labs", location: "New York, NY · Hybrid", type: "Full-time", posted: "2 days ago", description: "Join a small, collaborative product team designing tools that help community organizations do their best work. You will partner with research, engineering, and customer teams from day one.", tags: ["Figma", "User research", "Early career"], logo: "NL", applicationUrl: "https://www.google.com/search?q=Northstar+Labs+careers" },
  { id: "job-2", title: "Program Coordinator", company: "Bright Futures Network", location: "Chicago, IL", type: "Full-time", posted: "5 days ago", description: "Help coordinate a growing set of programs that connect talented students with mentors, internships, and the resources to thrive.", tags: ["Program design", "Community", "Nonprofit"], logo: "BF", applicationUrl: "https://www.google.com/search?q=Bright+Futures+Network+careers" },
  { id: "job-3", title: "Data & Insights Fellow", company: "Civic Thread", location: "Remote · US", type: "Fellowship", posted: "1 week ago", description: "Turn questions into insight for a civic technology team. This fellowship is designed for a curious analyst who wants to work across research, dashboards, and storytelling.", tags: ["SQL", "Data storytelling", "Civic tech"], logo: "CT", applicationUrl: "https://www.google.com/search?q=Civic+Thread+careers" },
  { id: "job-4", title: "Operations Analyst", company: "Mosaic Health", location: "Atlanta, GA · Hybrid", type: "Full-time", posted: "2 weeks ago", description: "Support the operating rhythm of a mission-led health organization as it grows. The role blends project coordination, analysis, and thoughtful problem solving.", tags: ["Analytics", "Project management", "Healthcare"], logo: "MH", applicationUrl: "https://www.google.com/search?q=Mosaic+Health+careers" },
];

export interface DirectoryRepository {
  list(): DirectoryMember[];
}

export interface JobRepository {
  list(): Job[];
  findById(id: string): Job | null;
}

export class InMemoryDirectoryRepository implements DirectoryRepository {
  list(): DirectoryMember[] {
    return directoryMembers;
  }
}

export class InMemoryJobRepository implements JobRepository {
  list(): Job[] {
    return jobs;
  }

  findById(id: string): Job | null {
    return jobs.find((job) => job.id === id) ?? null;
  }
}
