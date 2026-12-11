import { BetaTester } from './sections/BetaTester'
import { Footer } from './sections/Footer'
import { Hero } from './sections/Hero'
import { LiveTicker } from './sections/LiveTicker'
import { Nav } from './sections/Nav'
import { Trust } from './sections/Trust'
import { WhatItDoes } from './sections/WhatItDoes'

// The page is a stack of independent sections. Copy for each lives in
// src/content.ts.
export function App() {
  return (
    <>
      <Nav />
      <LiveTicker />
      <main>
        <Hero />
        <WhatItDoes />
        <Trust />
        <BetaTester />
      </main>
      <Footer />
    </>
  )
}
