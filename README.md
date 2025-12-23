# Image Optimizer

CLI tool to optimize images for web using Sharp.

## Usage

```bash
pnpm start
```

The CLI will prompt you for:

- **Source directory** - where your images are (default: `./images`)
- **Output directory** - where optimized images go (default: `./optimized`)
- **Preset** - optimization level based on image importance
- **Output format** - webp, avif, jpeg, or keep original

## Presets

| Preset    | Max Width | Quality | Use Case                  |
| --------- | --------- | ------- | ------------------------- |
| hero      | 2400px    | 85      | Large hero/banner images  |
| standard  | 1200px    | 80      | Regular content images    |
| thumbnail | 400px     | 75      | Small previews/thumbnails |

## Build

```bash
pnpm build
```
