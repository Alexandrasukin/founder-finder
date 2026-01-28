const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initialize SQLite database
const db = new Database(path.join(__dirname, 'founders.db'));

// Create table if not exists
db.exec(`
  CREATE TABLE IF NOT EXISTS searches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    website TEXT NOT NULL,
    founder TEXT,
    searched_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// API endpoint to search for founder
app.post('/api/search', async (req, res) => {
  const { website } = req.body;

  if (!website) {
    return res.status(400).json({ error: 'Website is required' });
  }

  // Clean up website input to get company name
  const cleanWebsite = website
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('.')[0]; // Get just the company name (e.g., "stripe" from "stripe.com")

  try {
    let founder = null;

    // Try Wikipedia API
    founder = await searchWikipedia(cleanWebsite);

    // Store in database
    const stmt = db.prepare('INSERT INTO searches (website, founder) VALUES (?, ?)');
    const result = stmt.run(website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0], founder);

    res.json({
      id: result.lastInsertRowid,
      website: website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0],
      founder,
      searched_at: new Date().toISOString()
    });

  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: err.message });
  }
});

async function searchWikipedia(companyName) {
  try {
    // First, search for the company on Wikipedia
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(companyName + ' company')}&format=json&srlimit=5`;

    console.log(`Searching Wikipedia for: ${companyName}`);

    const searchResponse = await fetch(searchUrl);
    const searchData = await searchResponse.json();

    if (!searchData.query?.search?.length) {
      console.log('No Wikipedia results found');
      return null;
    }

    // Try each search result
    for (const result of searchData.query.search) {
      const pageTitle = result.title;
      console.log(`Checking Wikipedia page: ${pageTitle}`);

      // Get the page content with parsed HTML
      const pageUrl = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&format=json&prop=text`;

      const pageResponse = await fetch(pageUrl);
      const pageData = await pageResponse.json();

      if (pageData.parse?.text?.['*']) {
        const html = pageData.parse.text['*'];
        const $ = cheerio.load(html);

        // Look for founder in the infobox
        let founder = null;

        // Method 1: Look for "Founder" or "Founded by" row in infobox
        $('.infobox tr').each((i, row) => {
          const header = $(row).find('th').text().toLowerCase().trim();
          if (header.includes('founder') || header.includes('founded by')) {
            const value = $(row).find('td').text().trim();
            if (value && !founder) {
              // Clean up the founder name
              founder = cleanFounderName(value);
            }
          }
        });

        if (founder) {
          console.log(`Found founder in infobox: ${founder}`);
          return founder;
        }

        // Method 2: Look in the first paragraph for "founded by"
        const firstParagraph = $('p').first().text();
        const founderMatch = firstParagraph.match(/founded (?:by|in \d{4} by) ([A-Z][a-z]+ [A-Z][a-z]+(?:(?:,| and | & )[A-Z][a-z]+ [A-Z][a-z]+)*)/i);

        if (founderMatch) {
          founder = cleanFounderName(founderMatch[1]);
          console.log(`Found founder in text: ${founder}`);
          return founder;
        }
      }
    }

    return null;
  } catch (error) {
    console.error('Wikipedia API error:', error);
    return null;
  }
}

function cleanFounderName(text) {
  // Remove reference markers like [1], [2], etc.
  let cleaned = text.replace(/\[\d+\]/g, '');

  // Remove newlines and extra whitespace
  cleaned = cleaned.replace(/\n/g, ', ').replace(/\s+/g, ' ').trim();

  // Remove common suffixes that aren't names
  cleaned = cleaned.replace(/\(.*?\)/g, '').trim();

  // If there are multiple founders separated by newlines or commas, format them nicely
  const parts = cleaned.split(/[,\n]/).map(p => p.trim()).filter(p => p && p.length > 2);

  if (parts.length > 1) {
    // Take up to 4 founders
    return parts.slice(0, 4).join(', ');
  }

  return cleaned;
}

// Get all past searches
app.get('/api/searches', (req, res) => {
  const stmt = db.prepare('SELECT * FROM searches ORDER BY searched_at DESC LIMIT 50');
  const searches = stmt.all();
  res.json(searches);
});

// Delete a search
app.delete('/api/searches/:id', (req, res) => {
  const stmt = db.prepare('DELETE FROM searches WHERE id = ?');
  stmt.run(req.params.id);
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
