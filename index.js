const puppeteer = require('puppeteer');
const fs = require('fs');
const fsPromises = fs.promises;
const path = require('path');
const winston = require('winston');

// ----------------- CONFIG -----------------
const classesToRemove = ['ads', 'popup']; // Example classes to remove
const idsToRemove = ['subscribe-banner', 'comments-section']; // Example ids to remove
const pdfOutputDir = path.join(__dirname, 'output');
const pageMargins = { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' };

// Puppeteer options
const puppeteerOptions = { headless: true };

// ----------------- LOGGER -----------------
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.simple()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: path.join(__dirname, 'app.log'), maxsize: 5242880, maxFiles: 5 })
  ]
});

// ----------------- UTILITIES -----------------
async function saveDebugFile(filename, content) {
  const filePath = path.join(pdfOutputDir, filename);
  await fsPromises.mkdir(pdfOutputDir, { recursive: true });
  await fsPromises.writeFile(filePath, content).catch(err => logger.warn(`Failed to save ${filename}: ${err.message}`));
}

// ----------------- CONTENT EXTRACTION -----------------
async function extractContent(page, baseUrl) {
  logger.info('Waiting for articles to load...');
  const title = await page.title();
  const html = await page.content();
  await saveDebugFile(`raw-${title}.html`, html);

  await page.waitForSelector('article', { timeout: 5000 }).catch(() => {
    logger.warn('No article elements found; proceeding with available content.');
  });

  const extractedContent = await page.evaluate((baseUrl, classesToRemove, idsToRemove) => {
    const container = document.createElement('div');
    const articles = document.querySelectorAll('article');
    if (!articles.length) {
      container.innerHTML = '<p><span>Error:</span> No articles found.</p>';
      return container.innerHTML;
    }
    articles.forEach(article => container.appendChild(article.cloneNode(true)));

    classesToRemove.forEach(cls => container.querySelectorAll(`.${cls}`).forEach(el => el.remove()));
    idsToRemove.forEach(id => {
      const el = container.querySelector(`#${id}`);
      if (el) el.remove();
    });

    container.querySelectorAll('button').forEach(el => el.remove());

    const seenSrcs = new Set();
    container.querySelectorAll('img').forEach(img => {
      if (!img.src) return;
      if (seenSrcs.has(img.src)) img.remove();
      else seenSrcs.add(img.src);
      if (img.src && !img.src.startsWith('http')) img.src = new URL(img.src, baseUrl).href;
    });

    container.querySelectorAll('[style*="background-image"]').forEach(el => {
      const style = el.getAttribute('style');
      const match = style.match(/url\(['"]?(.+?)['"]?\)/);
      if (match && match[1] && !match[1].startsWith('http')) {
        el.style.backgroundImage = `url('${new URL(match[1], baseUrl).href}')`;
      }
    });

    return container.innerHTML;
  }, baseUrl, classesToRemove, idsToRemove);

  logger.info('Extracted content length:', extractedContent.length);
  return extractedContent;
}

// ----------------- MODIFY CONTENT -----------------
async function modifyContent(page, extractedContent, pageTitle) {
  const modifiedHtml = await page.evaluate((content, pageTitle) => {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = content;

    const titleHeading = document.createElement('h1');
    titleHeading.style.cssText = 'text-align: center; font-size: 24px; margin-bottom: 20px; color: #333;';
    titleHeading.innerText = pageTitle;
    tempDiv.prepend(titleHeading);

    return tempDiv.innerHTML;
  }, extractedContent, pageTitle);

  logger.info('Modified HTML length:', modifiedHtml.length);
  return modifiedHtml;
}

// ----------------- PDF GENERATION -----------------
async function generatePDF(page, modifiedHtml, outputPath) {
  logger.info('Generating PDF...');

  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8">
        <title>PDF Export</title>
      </head>
      <body>${modifiedHtml}</body>
    </html>
  `;

  await page.setContent(htmlContent, { waitUntil: 'networkidle0' });

  // Wait for images to load
  await page.evaluate(async () => {
    const images = Array.from(document.querySelectorAll('img'));
    await Promise.all(images.map(img => {
      if (img.complete) return Promise.resolve();
      return new Promise(resolve => {
        img.addEventListener('load', resolve);
        img.addEventListener('error', resolve);
      });
    }));
  });

  await fsPromises.mkdir(path.dirname(outputPath), { recursive: true });

  await page.pdf({
    path: outputPath,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: `
      <div style="font-size:10px; margin-top:22px; text-align:center; width:100%; color:#555;">
        PDF generated by Local HTML to PDF Script
      </div>
    `,
    margin: pageMargins
  });

  logger.info(`PDF generated successfully at ${outputPath}`);
}

// ----------------- MAIN SCRIPT -----------------
(async () => {
  const localFile = process.argv[2];
  if (!localFile) {
    console.error('Usage: node script.js path/to/local.html');
    process.exit(1);
  }

  const filePath = path.resolve(localFile);
  const fileUrl = 'file://' + filePath;
  const browser = await puppeteer.launch(puppeteerOptions);
  const page = await browser.newPage();

  try {
    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });
    const baseUrl = fileUrl;

    const extractedContent = await extractContent(page, baseUrl);
    const modifiedHtml = await modifyContent(page, extractedContent, path.basename(filePath, '.html'));
    const outputPdfPath = path.join(pdfOutputDir, `${path.basename(filePath, '.html')}.pdf`);

    await generatePDF(page, modifiedHtml, outputPdfPath);
    logger.info('Process completed successfully!');
  } catch (err) {
    logger.error('Error during PDF generation:', err.message);
  } finally {
    await browser.close();
  }
})();
