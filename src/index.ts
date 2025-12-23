#!/usr/bin/env node
import { input, select } from "@inquirer/prompts";
import chalk from "chalk";
import { glob } from "glob";
import ora from "ora";
import path from "path";
import fs from "fs/promises";
import sharp from "sharp";

type Preset = "hero" | "standard" | "thumbnail";
type Format = "webp" | "avif" | "jpeg" | "original";

interface PresetConfig {
  maxWidth: number;
  quality: number;
  description: string;
}

interface ResponsiveVariant {
  suffix: string;
  width: number;
  height: number;
  quality: number;
}

// Responsive variants for hero images (tablet and phone)
// Same quality as hero, just cropped to better aspect ratios for each device
const HERO_VARIANTS: ResponsiveVariant[] = [
  { suffix: "-md", width: 2048, height: 1536, quality: 85 }, // Tablet: 4:3 (landscape)
  { suffix: "-sm", width: 1280, height: 1280, quality: 85 }, // Phone: 1:1 (square, works well on narrow screens)
];

const PRESETS: Record<Preset, PresetConfig> = {
  hero: {
    maxWidth: 2400,
    quality: 85,
    description: "Large hero/banner images + responsive variants",
  },
  standard: {
    maxWidth: 1200,
    quality: 80,
    description: "Regular content images",
  },
  thumbnail: {
    maxWidth: 400,
    quality: 75,
    description: "Small previews/thumbnails",
  },
};

const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "avif", "gif", "tiff"];

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

async function getImageFiles(srcDir: string): Promise<string[]> {
  const pattern = `**/*.{${IMAGE_EXTENSIONS.join(",")}}`;
  return glob(pattern, { cwd: srcDir, nocase: true });
}

function getOutputExtension(format: Format, originalExt: string): string {
  switch (format) {
    case "webp":
      return "webp";
    case "avif":
      return "avif";
    case "jpeg":
      return "jpg";
    case "original":
      return originalExt;
  }
}

function applyFormat(
  pipeline: sharp.Sharp,
  format: Format,
  originalExt: string,
  quality: number
): sharp.Sharp {
  switch (format) {
    case "webp":
      return pipeline.webp({ quality });
    case "avif":
      return pipeline.avif({ quality });
    case "jpeg":
      return pipeline.jpeg({ quality });
    case "original":
      if (originalExt === "png") {
        return pipeline.png({ quality });
      } else if (originalExt === "jpg" || originalExt === "jpeg") {
        return pipeline.jpeg({ quality });
      } else if (originalExt === "webp") {
        return pipeline.webp({ quality });
      } else if (originalExt === "avif") {
        return pipeline.avif({ quality });
      }
      return pipeline;
  }
}

async function optimizeImage(
  inputPath: string,
  outputPath: string,
  preset: PresetConfig,
  format: Format
): Promise<{ inputSize: number; outputSize: number }> {
  const inputBuffer = await fs.readFile(inputPath);
  const inputSize = inputBuffer.length;

  let pipeline = sharp(inputBuffer).resize({
    width: preset.maxWidth,
    withoutEnlargement: true,
  });

  const ext = path.extname(inputPath).toLowerCase().slice(1);
  const outputExt = getOutputExtension(format, ext);
  pipeline = applyFormat(pipeline, format, ext, preset.quality);

  const finalOutputPath =
    format === "original"
      ? outputPath
      : outputPath.replace(/\.[^.]+$/, `.${outputExt}`);

  await fs.mkdir(path.dirname(finalOutputPath), { recursive: true });
  const outputBuffer = await pipeline.toBuffer();
  await fs.writeFile(finalOutputPath, outputBuffer);

  return { inputSize, outputSize: outputBuffer.length };
}

async function createHeroVariants(
  inputPath: string,
  outputPath: string,
  format: Format
): Promise<{ totalOutputSize: number; variantsCreated: string[] }> {
  const inputBuffer = await fs.readFile(inputPath);
  const ext = path.extname(inputPath).toLowerCase().slice(1);
  const outputExt = getOutputExtension(format, ext);
  const baseName = path.basename(outputPath).replace(/\.[^.]+$/, "");
  const outputDir = path.dirname(outputPath);

  let totalOutputSize = 0;
  const variantsCreated: string[] = [];

  for (const variant of HERO_VARIANTS) {
    let pipeline = sharp(inputBuffer).resize({
      width: variant.width,
      height: variant.height,
      fit: "cover",
      position: "center",
    });

    pipeline = applyFormat(pipeline, format, ext, variant.quality);

    const variantPath = path.join(
      outputDir,
      `${baseName}${variant.suffix}.${outputExt}`
    );

    await fs.mkdir(outputDir, { recursive: true });
    const outputBuffer = await pipeline.toBuffer();
    await fs.writeFile(variantPath, outputBuffer);

    totalOutputSize += outputBuffer.length;
    variantsCreated.push(`${baseName}${variant.suffix}.${outputExt}`);
  }

  return { totalOutputSize, variantsCreated };
}

async function main() {
  console.log(chalk.bold.cyan("\n  Image Optimizer\n"));

  const srcDir = await input({
    message: "Source directory",
    default: "./images",
  });

  const outDir = await input({
    message: "Output directory",
    default: "./optimized",
  });

  const preset = await select<Preset>({
    message: "Preset",
    choices: [
      {
        value: "standard",
        name: "standard - Regular content images (1200px, q80)",
      },
      {
        value: "hero",
        name: "hero - Hero images (2400px + tablet/phone variants)",
      },
      { value: "thumbnail", name: "thumbnail - Small previews (400px, q75)" },
    ],
    default: "standard",
  });

  const format = await select<Format>({
    message: "Output format",
    choices: [
      { value: "webp", name: "webp - Best compression, wide support" },
      { value: "avif", name: "avif - Better compression, newer browsers" },
      { value: "jpeg", name: "jpeg - Universal compatibility" },
      { value: "original", name: "original - Keep source format" },
    ],
    default: "webp",
  });

  const resolvedSrc = path.resolve(srcDir);
  const resolvedOut = path.resolve(outDir);

  const spinner = ora("Finding images...").start();
  const files = await getImageFiles(resolvedSrc);

  if (files.length === 0) {
    spinner.fail(chalk.red(`No images found in ${resolvedSrc}`));
    process.exit(1);
  }

  spinner.text = `Processing ${files.length} images...`;

  const presetConfig = PRESETS[preset];
  const startTime = Date.now();
  let totalInputSize = 0;
  let totalOutputSize = 0;
  let processed = 0;
  let variantsTotal = 0;

  for (const file of files) {
    const inputPath = path.join(resolvedSrc, file);
    const outputPath = path.join(resolvedOut, file);

    try {
      const { inputSize, outputSize } = await optimizeImage(
        inputPath,
        outputPath,
        presetConfig,
        format
      );
      totalInputSize += inputSize;
      totalOutputSize += outputSize;
      processed++;
      spinner.text = `Processing ${processed}/${files.length}: ${file}`;

      // Create responsive variants for hero images
      if (preset === "hero") {
        const { totalOutputSize: variantsSize, variantsCreated } =
          await createHeroVariants(inputPath, outputPath, format);
        totalOutputSize += variantsSize;
        variantsTotal += variantsCreated.length;
        spinner.text = `Processing ${processed}/${files.length}: ${file} (+ ${variantsCreated.length} variants)`;
      }
    } catch (err) {
      spinner.warn(chalk.yellow(`Skipped ${file}: ${(err as Error).message}`));
      spinner.start();
    }
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const saved = totalInputSize - totalOutputSize;
  const percent =
    totalInputSize > 0 ? ((saved / totalInputSize) * 100).toFixed(0) : 0;

  spinner.succeed(chalk.green("Optimization complete!\n"));

  console.log(chalk.dim("  ─────────────────────────────────"));
  console.log(`  ${chalk.bold("Files processed:")}  ${processed}`);
  if (variantsTotal > 0) {
    console.log(`  ${chalk.bold("Variants created:")} ${variantsTotal}`);
  }
  console.log(
    `  ${chalk.bold("Original size:")}    ${formatBytes(totalInputSize)}`
  );
  console.log(
    `  ${chalk.bold("Optimized size:")}   ${formatBytes(totalOutputSize)}`
  );
  console.log(
    `  ${chalk.bold("Saved:")}            ${formatBytes(saved)} ${chalk.green(
      `(${percent}%)`
    )}`
  );
  console.log(`  ${chalk.bold("Time:")}             ${elapsed}s`);
  console.log(chalk.dim("  ─────────────────────────────────\n"));
}

main().catch((err) => {
  console.error(chalk.red("Error:"), err.message);
  process.exit(1);
});
