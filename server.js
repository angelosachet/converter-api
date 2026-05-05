const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const pdfParse = require("pdf-parse");
const Tesseract = require("tesseract.js");
const { fromPath } = require("pdf2pic");
const XLSX = require("xlsx");
const { execSync } = require("child_process");

const app = express();
const port = 13001;

const upload = multer({
  storage: multer.memoryStorage()
});

app.post("/extract", upload.single("data"), async (req, res) => {
  try {

    if (!req.file) {
      return res.status(400).send("Nenhum arquivo enviado");
    }

    const file = req.file;
    const ext = path.extname(file.originalname).toLowerCase();
    let extractedText = "";

    /*
    |--------------------------------------------------------------------------
    | PDF
    |--------------------------------------------------------------------------
    */

    if (ext === ".pdf") {

      const pdfData = await pdfParse(file.buffer);
      extractedText = pdfData.text;

      // Se PDF não tiver texto real → OCR
      if (!extractedText || extractedText.trim().length < 50) {

        const id = uuidv4();
        const tempPdfPath = `/tmp/${id}.pdf`;
        fs.writeFileSync(tempPdfPath, file.buffer);

        const convert = fromPath(tempPdfPath, {
          density: 400,
          saveFilename: id,
          savePath: "/tmp",
          format: "png",
          width: 2480,
          height: 3508
        });

        const pages = await convert.bulk(-1);

        let ocrText = "";

        for (let page of pages) {

          const processedImagePath = page.path.replace(".png", "-processed.png");

          // 🔥 PRÉ-PROCESSAMENTO DE IMAGEM
          execSync(`
            convert ${page.path} \
            -colorspace Gray \
            -contrast-stretch 0 \
            -sharpen 0x1 \
            -threshold 60% \
            ${processedImagePath}
          `);

          const result = await Tesseract.recognize(
            processedImagePath,
            "por+eng",
            {
              tessedit_pageseg_mode: 6,
              tessedit_ocr_engine_mode: 1,
              logger: m => console.log(m)
            }
          );

          ocrText += "\n\n" + result.data.text;

          fs.unlinkSync(page.path);
          fs.unlinkSync(processedImagePath);
        }

        extractedText = ocrText;
        fs.unlinkSync(tempPdfPath);
      }
    }

    /*
    |--------------------------------------------------------------------------
    | TXT / CSV
    |--------------------------------------------------------------------------
    */

    else if (ext === ".txt" || ext === ".csv" || ext === ".xml") {
      extractedText = file.buffer.toString("utf8");
    }

    /*
    |--------------------------------------------------------------------------
    | XLSX
    |--------------------------------------------------------------------------
    */

    else if (ext === ".xlsx" || ext === ".xls") {
      const workbook = XLSX.read(file.buffer, { type: "buffer" });
      const sheetNames = workbook.SheetNames;

      sheetNames.forEach(name => {
        const sheet = workbook.Sheets[name];
        const data = XLSX.utils.sheet_to_csv(sheet);
        extractedText += `\n--- Sheet: ${name} ---\n`;
        extractedText += data;
      });
    }

    else {
      return res.status(400).send("Formato não suportado");
    }

    return res.json({
      success: true,
      text: extractedText
    });

  } catch (error) {
    console.error(error);
    return res.status(500).send("Erro ao converter arquivo");
  }
});

app.listen(port, () => {
  console.log(`Universal Extractor + OCR PRO rodando na porta ${port}`);
});
