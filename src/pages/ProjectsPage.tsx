// Serves /projects; the featured project list is shared with the homepage Projects component.
import Projects from '../components/home/Projects'

export default function ProjectsPage() {
  return (
    <main className="home-scroll relative isolate overflow-hidden bg-transparent">
      <Projects />
    </main>
  )
}
