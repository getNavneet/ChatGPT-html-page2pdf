# ChatGPT HTML to PDF Converter

## Usage Guide

1. Save the ChatGPT conversation as an HTML page  
   → Press `Ctrl + S` (or right-click → Save as...) on the chat page.

2. Run the script with the file path:

```bash
node index.js path/to/file.html
```
example if you have html page in same directory

```bash
node index.js ChatGPT.html
```

This will generate a PDF file in the `output` folder.


## Requirements

- Node.js
- libraries 
```bash 
npm install puppeteer winston 
```


## Output
The generated PDF files will be saved in the `output` folder.


## Use case

This script is particularly useful if you are using the chatGPT without logged in and there is no browser extension you have installed already and in this case you get difficult to save the chat and this script is created particularly for that one edge case i faced recently.









