import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Mail, MapPin, Menu, Phone } from "lucide-react";
import { buttonVariants, Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { href: "#about", label: "About FEC" },
  { href: "#programs", label: "Programs" },
  { href: "#campus-life", label: "Campus Life" },
  { href: "#stories", label: "Stories" },
];

const PILLARS = [
  {
    title: "Transformative Education",
    text: "With a plan to impart knowledge across disciplines, we build a platform where learning meets hands-on projects, workshops, and guided mentorship.",
  },
  {
    title: "Pioneering Research",
    text: "Discover future technologies. Join faculty-led initiatives, publish journals, and patent breakthroughs in state-of-the-art incubation centres.",
  },
  {
    title: "Global Impact & Engagement",
    text: "Our students lead local projects with international impacts, building web portals, software utilities, and sustainable hardware systems.",
  },
];

const COMMUNITY = [
  {
    title: "Clubs and Organizations",
    text: "Join student-run clubs ranging from technical coders (FEC Open Source Club, AI Guild) to cultural arts (The Felix Theater Group, Literary Council) and sports societies. Grow your management and teamwork credentials.",
    action: "Join a club",
  },
  {
    title: "Student Support Services",
    text: "Our comprehensive counselling framework offers psychological checkups, academic assistance, peer mentoring, and intensive placement preparation to ensure you stay healthy and succeed professionally.",
    action: "Access support",
  },
];

const STORIES = [
  {
    topic: "International",
    title: "FEC Team Receives Outstanding Poster Award at IEEE Photonics Conference",
    text: "Undergrad researchers showcase energy-efficient optical routers for cloud computing centers.",
  },
  {
    topic: "Alumni relations",
    title: "Alumni Network Funds $2.5M Smart Grid Incubation Laboratory",
    text: "The facility will house prototype wind turbines and clean energy test beds for student thesis.",
  },
  {
    topic: "Research",
    title: "Dr. Kelly Dunstan Publishes New Research on Nanocomposite Materials",
    text: "The breakthrough details lightweight shielding compounds designed for space exploration rockets.",
  },
  {
    topic: "Sports",
    title: "Athletics Board Names New Head Coach of FEC Men's Basketball Team",
    text: "Former national league forward takes over leadership of the varsity squad.",
  },
];

const wrap = "mx-auto w-full max-w-6xl px-4 md:px-8";
const heading = "font-serif text-3xl leading-tight md:text-4xl";
const focus = "rounded outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const focusOnDark = "rounded outline-none focus-visible:ring-3 focus-visible:ring-accent";
const outlineOnDark = cn(
  buttonVariants({ variant: "outline", size: "lg" }),
  "border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white dark:border-white/40 dark:bg-transparent dark:hover:bg-white/10",
);

export default function HomePage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background">
        <div className={cn(wrap, "flex h-18 items-center justify-between gap-4")}>
          <Link href="/" className={cn("flex min-w-0 items-center gap-3", focus)}>
            <Image src="/Fec LOGO (1).png" alt="" width={44} height={44} className="size-11 shrink-0 object-contain" priority />
            <span className="font-serif leading-tight sm:text-lg">Faridpur Engineering College</span>
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
            {SECTIONS.map(({ href, label }) => (
              <Link key={href} href={href} className={cn("py-2 text-sm font-medium underline-offset-8 hover:underline", focus)}>
                {label}
              </Link>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link href="/notes" className={cn(buttonVariants({ variant: "accent" }), "max-sm:hidden")}>
              Notes &amp; Questions
            </Link>
            <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
              <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" />}>
                <Menu className="size-5" />
              </SheetTrigger>
              <SheetContent side="right" className="p-5">
                <SheetTitle>Menu</SheetTitle>
                <nav aria-label="Menu" className="flex flex-col">
                  {SECTIONS.map(({ href, label }) => (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setIsMenuOpen(false)}
                      className={cn("flex h-12 items-center border-b text-base font-medium", focus)}
                    >
                      {label}
                    </Link>
                  ))}
                </nav>
                <Link href="/notes" className={cn(buttonVariants({ variant: "accent", size: "lg" }))}>
                  Notes &amp; Questions
                </Link>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main>
        <section className="bg-deep text-deep-foreground">
          <div className="grid lg:min-h-[36rem] lg:grid-cols-2">
            <div className="flex flex-col justify-center px-4 py-14 md:px-8 lg:py-20 lg:pr-14 lg:pl-[max(2rem,calc((100vw-72rem)/2+2rem))]">
              <h1 className="font-serif text-4xl leading-[1.08] sm:text-5xl xl:text-6xl">
                Innovate. Create. Lead the Future.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-deep-muted">
                At Faridpur Engineering College, we foster scientific curiosity, pioneering research, and real-world problem solving. Our students shape a better tomorrow.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/notes" className={cn(buttonVariants({ variant: "accent", size: "lg" }))}>
                  Get student notes
                </Link>
                <Link href="#about" className={outlineOnDark}>
                  Learn more
                </Link>
              </div>
            </div>
            <div className="relative min-h-64 sm:min-h-96">
              <Image
                src="/campus_hero.png"
                alt="Illustration of the college building, with students walking past a fountain"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-cover"
              />
            </div>
          </div>
        </section>

        <section className={cn(wrap, "grid gap-10 py-16 md:grid-cols-3 md:gap-12 md:py-20")}>
          {PILLARS.map(({ title, text }) => (
            <div key={title}>
              <h2 className="text-xl font-semibold">{title}</h2>
              <p className="mt-3 leading-relaxed text-muted-foreground">{text}</p>
            </div>
          ))}
        </section>

        <section id="about" className="scroll-mt-18 bg-muted py-16 md:py-24">
          <div className={cn(wrap, "grid items-start gap-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16")}>
            <div>
              <h2 className={heading}>Our Mission: Engineering a Sustainable &amp; Smart Future</h2>
              <div className="mt-6 flex max-w-[65ch] flex-col gap-4 leading-relaxed text-muted-foreground">
                <p>
                  Founded in 2010, Faridpur Engineering College has stood as a vanguard of engineering excellence. Over more than a decade, we have evolved from a local technical institute into an internationally recognized autonomous research institution. Our focus is to produce thinking leaders capable of writing clean solutions for complex global issues.
                </p>
                <p>
                  Through rigorous academic instruction, collaborative projects, and industry alignment, we empower students to push boundaries. Our curriculum is tailored dynamically in consultation with technology giants and top-tier researchers, ensuring our graduates are ready to lead immediately.
                </p>
                <p>
                  We believe that engineering is a creative art and a public responsibility. Hence, our students run open source hubs, contribute notes publicly, and design solutions that empower marginalized communities.
                </p>
              </div>
            </div>
            <figure>
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-secondary">
                <Image
                  src="/campus_lab.png"
                  alt="Illustration of a modern electronics laboratory"
                  fill
                  sizes="(max-width: 1024px) 100vw, 45vw"
                  className="object-cover"
                />
              </div>
              <figcaption className="mt-3 text-sm text-muted-foreground">Advanced lab equipment</figcaption>
            </figure>
          </div>
        </section>

        <section id="programs" className="scroll-mt-18 py-16 md:py-24">
          <div className={cn(wrap, "grid gap-8 lg:grid-cols-2 lg:gap-16")}>
            <div>
              <h2 className={heading}>Study Programs</h2>
              <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">
                Focused undergraduate study designed to build strong engineering foundations for the future.
              </p>
            </div>
            <div className="rounded-xl border bg-card p-6 md:p-8">
              <h3 className="text-xl font-semibold">Bachelors</h3>
              <p className="mt-3 leading-relaxed text-muted-foreground">
                Our comprehensive undergraduate engineering programs provide strong foundations in technology, innovation, and practical problem solving for future leaders.
              </p>
              <Link href="#contact" className={cn(buttonVariants({ variant: "outline" }), "mt-6")}>
                Ask about admission
              </Link>
            </div>
          </div>
        </section>

        <section id="campus-life" className="scroll-mt-18 bg-deep py-16 text-deep-foreground md:py-24">
          <div className={wrap}>
            <h2 className={heading}>Campus Life</h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-deep-muted">
              Grow beyond classrooms through competitive events, sports activities, cultural festivals, and community groups.
            </p>
            <div className="mt-12 grid gap-10 md:grid-cols-2 md:gap-16">
              {COMMUNITY.map(({ title, text, action }) => (
                <div key={title}>
                  <h3 className="text-xl font-semibold">{title}</h3>
                  <p className="mt-3 leading-relaxed text-deep-muted">{text}</p>
                  <Link
                    href="#contact"
                    className={cn("mt-4 inline-block py-2 font-medium text-accent underline underline-offset-4 hover:text-white", focusOnDark)}
                  >
                    {action}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="stories" className="scroll-mt-18 py-16 md:py-24">
          <div className={wrap}>
            <h2 className={heading}>Our Latest Stories</h2>
            <div className="mt-10 grid gap-12 lg:grid-cols-2 lg:gap-16">
              <article>
                <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-secondary">
                  <Image
                    src="/campus_life.png"
                    alt="Illustration of students working together on campus"
                    fill
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    className="object-cover"
                  />
                </div>
                <h3 className="mt-5 text-2xl leading-snug font-semibold">
                  Designing for the Future: Students Take on Global Tech Challenges
                </h3>
                <p className="mt-3 leading-relaxed text-muted-foreground">
                  Faridpur Engineering College teams clean up awards in the International Green Energy Hackathon. Students designed automated battery management grids using Raspberry Pi arrays.
                </p>
              </article>
              <ul className="divide-y">
                {STORIES.map(({ topic, title, text }) => (
                  <li key={title} className="py-5 first:pt-0 last:pb-0">
                    <h3 className="font-semibold">{title}</h3>
                    <p className="mt-1.5 text-muted-foreground">{text}</p>
                    <p className="mt-1.5 text-sm text-accent-strong">{topic}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="bg-accent text-accent-foreground">
          <div className={cn(wrap, "flex flex-col items-start justify-between gap-8 py-14 lg:flex-row lg:items-center")}>
            <div>
              <h2 className={heading}>Seize your future now</h2>
              <p className="mt-3 max-w-xl text-lg leading-relaxed">
                Join a collaborative community that challenges you to push tech boundaries. Learn, research, and innovate with world-class faculty.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link
                href="#contact"
                className={cn(buttonVariants({ size: "lg" }), "bg-[#062a27] text-white hover:bg-[#0c4640]")}
              >
                Apply for admission
              </Link>
              <Link
                href="/notes"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "border-[#062a27]/60 bg-transparent text-[#062a27] hover:bg-[#062a27]/10 hover:text-[#062a27] dark:border-[#062a27]/60 dark:bg-transparent dark:hover:bg-[#062a27]/10",
                )}
              >
                Explore NoteKhata
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer id="contact" className="scroll-mt-18 bg-deep py-14 text-deep-muted">
        <div className={cn(wrap, "grid gap-10 md:grid-cols-[minmax(0,2fr)_1fr_1fr]")}>
          <div>
            <p className="font-serif text-lg text-white">Faridpur Engineering College</p>
            <p className="mt-3 max-w-sm leading-relaxed">
              A premier autonomous engineering institution committed to research-led curricula, innovative student development, and social empowerment.
            </p>
            <address className="mt-6 flex flex-col gap-3 not-italic">
              <span className="flex gap-3">
                <MapPin className="mt-1 size-4 shrink-0 text-accent" />
                100 Technology Boulevard, Academic Plaza, FEC Campus, NY 10027
              </span>
              <a href="mailto:info@felixcollege.edu" className={cn("flex w-fit gap-3 hover:text-white", focusOnDark)}>
                <Mail className="mt-1 size-4 shrink-0 text-accent" />
                info@felixcollege.edu
              </a>
              <span className="flex gap-3">
                <Phone className="mt-1 size-4 shrink-0 text-accent" />
                +1 (555) 019-2834 / +1 (555) 019-2835
              </span>
            </address>
          </div>
          <nav aria-label="College">
            <p className="mb-2 font-semibold text-white">College</p>
            {SECTIONS.map(({ href, label }) => (
              <Link key={href} href={href} className={cn("block py-1.5 hover:text-white", focusOnDark)}>
                {label}
              </Link>
            ))}
          </nav>
          <nav aria-label="Students">
            <p className="mb-2 font-semibold text-white">Students</p>
            <Link href="/notes" className={cn("block py-1.5 hover:text-white", focusOnDark)}>NoteKhata</Link>
            <Link href="/notes/files?type=notes" className={cn("block py-1.5 hover:text-white", focusOnDark)}>Lecture notes</Link>
            <Link href="/notes/files?type=questions" className={cn("block py-1.5 hover:text-white", focusOnDark)}>Past questions</Link>
          </nav>
        </div>
        <p className={cn(wrap, "mt-12 text-sm")}>
          © {new Date().getFullYear()} Faridpur Engineering College. All rights reserved.
        </p>
      </footer>
    </div>
  );
}
