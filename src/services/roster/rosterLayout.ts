
import sharp from 'sharp';
import logger from '../loggerService.js';
import { CONFIG } from './rosterConfig.js';
import { GridCell } from './types.js';

interface OCRDetection {
  description?: string;
  boundingPoly: {
    vertices: { x?: number; y?: number }[];
  };
}

interface RatingPosition {
  x: number;
  y: number;
  text: string;
  bounds: NonNullable<GridCell['piBounds']>;
}

// A rating's OCR box can include part of the class icon and shift the entire
// column. Look for both bright frame edges before moving any portrait crop.
export function alignCardFrames(grid: GridCell[], rgba: Buffer, image: { width: number; height: number }): void {
  for (const { bounds } of grid) {
    const { x, y, width, height } = bounds;
    if (width < 32 || width > image.width || y < 0 || y + height > image.height) continue;

    // Sample the straight sides, avoiding rounded corners and the top badge.
    const rows = Array.from({ length: 17 }, (_, i) =>
      Math.round(y + height * (0.26 + 0.042 * i)) * image.width * 4);
    const brightness = (column: number) => {
      let sum = 0;
      for (const row of rows) {
        const offset = row + column * 4;
        sum += rgba[offset] + rgba[offset + 1] + rgba[offset + 2];
      }
      return sum / (rows.length * 3);
    };

    // Only scan narrow strips around the predicted borders. An isolated
    // high-contrast feature (portrait, lettering, adjacent card) isn't enough.
    const edges = (center: number, direction: 1 | -1) => {
      // Compare three pixels on each side so single-pixel highlights in the
      // bevel and antialiased edges don't displace the outside border.
      const start = Math.max(3, Math.ceil(center - width * 0.135));
      const end = Math.min(image.width - 3, Math.floor(center + width * 0.135));
      const candidates: { column: number; contrast: number }[] = [];
      if (end < start) return candidates;
      const profile = Array.from({ length: end - start + 6 }, (_, i) => brightness(start - 3 + i));
      for (let column = start; column <= end; column++) {
        const i = column - start + 3;
        const before = profile[i - 3] + profile[i - 2] + profile[i - 1];
        const after = profile[i] + profile[i + 1] + profile[i + 2];
        const contrast = (after - before) * direction / 3;
        if (contrast >= 40) candidates.push({ column, contrast });
      }
      return candidates;
    };

    const left = edges(x, 1);
    if (!left.length) continue;
    const right = edges(x + width, -1);
    let bestScore = 0;
    let aligned = x;
    for (const a of left) {
      for (const b of right) {
        if (Math.abs(b.column - a.column - width) > width * 0.03) continue;
        const score = a.contrast + b.contrast;
        if (score <= bestScore) continue;
        bestScore = score;
        // The feature crop ratios are calibrated slightly inside the frame.
        aligned = (a.column + b.column - width) / 2 + width * 0.01;
      }
    }

    // Leave ordinary OCR jitter alone. Keep the original text boxes and stats.
    if (Math.abs(aligned - x) >= width * 0.017 && aligned >= 0 && aligned + width <= image.width) {
      bounds.x = aligned;
    }
  }
}

export class RosterLayoutService {
  public async estimateGridFromBG(detections: OCRDetection[], imageBuffer: Buffer): Promise<{
    grid: GridCell[],
    avgColDist: number,
    cellDims: { width: number, height: number },
    headerMinY: number
  }> {
    const cells: GridCell[] = [];

    const metadata = await sharp(imageBuffer).metadata();
    const imageWidth = metadata.width || 1000;

    // The DRAFTED footer contains class counts that OCR can join into one
    // number. Exclude it before a false anchor can change every card's size.
    const footer = detections.slice(1).find(text =>
      /\bDRAFTED\b/i.test(text.description ?? '') &&
      (text.boundingPoly.vertices[0]?.y ?? 0) > (metadata.height ?? 0) / 2
    );
    const footerY = footer?.boundingPoly.vertices[0]?.y ?? Infinity;
    const rankLabels = detections.slice(1).filter(d => /^(?:Rank\b|Rank\d|R\d)/i.test(d.description ?? ''));
    const piCandidates = detections.slice(1).filter((text) => {
      const [start, , end] = text.boundingPoly.vertices;
      if (!start || !end || (end.y ?? 0) >= footerY) return false;
      // Ratings have at least three horizontal digits. Reject tall background
      // marks even when the footer label is missing from the OCR response.
      const width = (end.x ?? 0) - (start.x ?? 0);
      const height = (end.y ?? 0) - (start.y ?? 0);
      if (height <= 0 || width < height) return false;
      // Stripping punctuation would turn deck counts (30/30) and timers
      // (4:44) into plausible power ratings and distort the grid spacing.
      if (/\d\s*[:/]\s*\d/.test(text.description ?? '')) return false;
      const cleanText = text.description?.replace(/[^\d]/g, '');
      const value = parseInt(cleanText || '0', 10);
      if (value > CONFIG.MIN_PI_VALUE) return true;
      // Low-rank 2-star cards can have less than 300 PI. Require their
      // Rank line just above the number so Sig. 200 cannot become an anchor.
      if (!/^\d{3}$/.test(text.description?.trim() ?? '') || value < 100) return false;
      return rankLabels.some(label => {
        const [left, , bottom] = label.boundingPoly.vertices;
        if (!left || !bottom) return false;
        const dx = (start.x ?? 0) - (left.x ?? 0);
        const gap = (start.y ?? 0) - (bottom.y ?? 0);
        return dx >= -height && dx <= 3 * height && gap >= -0.25 * height && gap <= height;
      });
    });

    logger.info({ candidateCount: piCandidates.length }, "PI Candidates Found");

    if (piCandidates.length === 0) {
      throw new Error("No Power Ratings found to anchor grid.");
    }

    // Header Detection (to ignore partial top rows)
    let headerMinY = 0;
    const headerKeywords = ['MASTERIES', 'CRAFTING'];
    for (const text of detections.slice(1)) {
      const desc = text.description;
      if (desc && headerKeywords.some(kw => desc.toUpperCase().includes(kw))) {
        const v = text.boundingPoly.vertices;
        const bottomY = Math.max(v[2]?.y || 0, v[3]?.y || 0);
        if (bottomY > headerMinY) {
          headerMinY = bottomY;
        }
      }
    }
    if (headerMinY > 0) {
      logger.info({ headerMinY }, "Detected Header Line, ignoring content above.");
    }

    const positions = piCandidates.map((pi: OCRDetection) => {
      const vertices = pi.boundingPoly?.vertices || [];
      const v0 = vertices[0] || { x: 0, y: 0 };
      const v2 = vertices[2] || { x: 0, y: 0 };
      
      const left = v0.x || 0;
      const top = v0.y || 0;
      const bottom = v2.y || 0;
      let x = left;
      const text = pi.description || '';
      const firstDigitIndex = text.search(/\d/);
      const height = bottom - top;

      if (firstDigitIndex > 0 && text.length > 0) {
        x += (height * 1.15);
      }

      return {
        x,
        y: bottom,
        text,
        bounds: { x: left, y: top, width: (v2.x || 0) - left, height },
      };
    }).filter(pos => pos.y > headerMinY);

    const sortedX = [...positions].sort((a, b) => a.x - b.x);
    const uniqueCols: number[] = [];
    if (sortedX.length > 0) {
      const cols: number[][] = [];
      let currentCol = [sortedX[0].x];
      for (let i = 1; i < sortedX.length; i++) {
        if (sortedX[i].x - currentCol[currentCol.length - 1] < 50) {
          currentCol.push(sortedX[i].x);
        } else {
          cols.push(currentCol);
          currentCol = [sortedX[i].x];
        }
      }
      cols.push(currentCol);

      // The true X coordinate is the maximum (rightmost) X in the cluster
      // because class icons prepended by OCR shift the bounding box left.
      uniqueCols.push(...cols.map(c => Math.max(...c)));
    }

    let avgColDist = 0;
    if (uniqueCols.length > 1) {
      let estColDist = imageWidth / 7;
      
      const rawDists: number[] = [];
      for (let i = 1; i < uniqueCols.length; i++) {
        rawDists.push(uniqueCols[i] - uniqueCols[i - 1]);
      }
      rawDists.sort((a, b) => a - b);
      const minValidDist = imageWidth * 0.03; // ~3% minimum column width
      const validEstDists = rawDists.filter(d => d > minValidDist);
      if (validEstDists.length > 0) {
        // Use a lower quartile to handle gaps while avoiding noise
        estColDist = validEstDists[Math.floor(validEstDists.length / 4)];
      }

      const validDists: number[] = [];
      for (let i = 1; i < uniqueCols.length; i++) {
        const d = uniqueCols[i] - uniqueCols[i - 1];
        const colsBetween = Math.round(d / estColDist);
        if (colsBetween > 0) {
          validDists.push(d / colsBetween);
        }
      }
      if (validDists.length > 0) {
        avgColDist = validDists.reduce((a, b) => a + b, 0) / validDists.length;
      } else {
        avgColDist = estColDist;
      }
    } else {
      avgColDist = imageWidth / 7;
    }

    const cellWidth = avgColDist * CONFIG.CELL_WIDTH_RATIO;
    const cellHeight = avgColDist * CONFIG.CELL_HEIGHT_RATIO;
    const cellDims = { width: cellWidth, height: cellHeight };

    for (const pos of this.splitMergedRatings(positions, uniqueCols, avgColDist)) {
      let powerRating = parseInt(pos.text.replace(/[^\d]/g, ''), 10);

      const closestColX = uniqueCols.reduce((prev, curr) =>
        Math.abs(curr - pos.x) < Math.abs(prev - pos.x) ? curr : prev
      );

      logger.debug({
        powerRating,
        posX: pos.x,
        closestColX,
        diff: closestColX - pos.x
      }, "Cell PI debugging");

      // If the bounding box is shifted left by >10 pixels relative to the clean column X,
      // it means OCR merged the class icon as a leading digit. Strip it.
      if (closestColX - pos.x > 10) {
        const prStr = powerRating.toString();
        if (prStr.length >= 5) {
          powerRating = parseInt(prStr.substring(1), 10);
          logger.debug({ powerRating }, "Stripped PI digit");
        }
      }

      const cellX = closestColX - (avgColDist * CONFIG.PI_OFFSET_X_RATIO);
      const cellY = pos.y - cellHeight + (cellHeight * CONFIG.PI_OFFSET_Y_RATIO);

      if (cellY < headerMinY) {
        continue;
      }

      const cellBounds = {
        x: cellX,
        y: cellY,
        width: cellWidth,
        height: cellHeight
      };

      let rank: number | undefined;
      let sigLevel: number | undefined;

      const candidateDetections = detections.filter(d => {
        if (!d.description) return false;
        const v = d.boundingPoly.vertices;
        const textCenterX = ((v[0]?.x || 0) + (v[2]?.x || 0)) / 2;
        const textBottomY = v[2]?.y || 0;

        const isAligned = Math.abs(textCenterX - closestColX) < (cellWidth * 0.6);
        const isAbove = textBottomY < pos.y && textBottomY > (cellY + cellHeight * 0.2);
        return isAligned && isAbove;
      });

      const combinedText = candidateDetections.map(d => d.description).join(' ');

      let rankMatch = combinedText.match(/Rank\s*(\d+)/i);
      if (!rankMatch) {
        rankMatch = combinedText.match(/\bR(\d+)\b/i);
      }

      let sigMatch = combinedText.match(/Sig[.\s]*(\d+)/i);
      if (!sigMatch) {
        sigMatch = combinedText.match(/\bS(\d+)\b/i);
      }

      if (rankMatch) rank = parseInt(rankMatch[1], 10);
      if (sigMatch) sigLevel = parseInt(sigMatch[1], 10);

      cells.push({
        bounds: cellBounds,
        piBounds: pos.bounds,
        powerRating: powerRating,
        rank,
        sigLevel
      });
    }

    // Post-process: detect and correct cells that are smaller due to the user
    // touching a champion card during screenshot capture.
    this.correctTouchedCells(cells, cellHeight);

    cells.sort((a, b) => {
      if (Math.abs(a.bounds.y - b.bounds.y) > cellHeight / 2) {
        return a.bounds.y - b.bounds.y;
      }
      return a.bounds.x - b.bounds.x;
    });

    return { grid: cells, avgColDist, cellDims, headerMinY };
  }

  private splitMergedRatings(positions: RatingPosition[], columns: number[], stride: number): RatingPosition[] {
    const columnTolerance = stride * 0.12;

    return positions.flatMap(position => {
      // Vision can join two five-digit ratings across the gap between adjacent cards.
      if (!/^[1-9]\d{4}[1-9]\d{4}$/.test(position.text)) return [position];

      const firstIndex = columns.findIndex(x => Math.abs(x - position.x) < columnTolerance);
      const firstX = columns[firstIndex];
      const secondX = columns[firstIndex + 1];
      if (firstIndex < 0 || secondX === undefined || Math.abs(secondX - firstX - stride) > columnTolerance) {
        return [position];
      }

      const ratingWidth = position.bounds.x + position.bounds.width - secondX;
      if (ratingWidth < stride * 0.3 || ratingWidth > stride * 0.65) return [position];

      const hasSeparateRating = positions.some(other => other !== position &&
        Math.abs(other.y - position.y) <= position.bounds.height &&
        (Math.abs(other.x - firstX) < columnTolerance || Math.abs(other.x - secondX) < columnTolerance));
      if (hasSeparateRating) return [position];

      return [
        { ...position, text: position.text.slice(0, 5), x: firstX, bounds: { ...position.bounds, width: ratingWidth } },
        { ...position, text: position.text.slice(5), x: secondX, bounds: { ...position.bounds, x: secondX, width: ratingWidth } },
      ];
    });
  }

  /**
   * Detects cells whose PI (Power Index) text sits higher than the row median,
   * which happens when the player touches a champion card during screenshot
   * capture — the card appears physically smaller in both dimensions.
   *
   * Model: the card compresses symmetrically from top and bottom by `c` pixels each.
   *   actual_PI_y = standard_PI_y  −  c × (2 × (1 − PI_OFFSET_Y_RATIO) − 1)
   * Solving for c:   c = delta / (2 × (1 − PI_OFFSET_Y_RATIO) − 1)
   * Corrected height: standard_height − 2 × c
   */
  private correctTouchedCells(cells: GridCell[], standardCellHeight: number): void {
    if (cells.length <= 1) return;

    // Group cells into rows by clustering on bounds.y (all cells in the same
    // row will have very similar Y values — within half a cell height).
    const rowThreshold = standardCellHeight * 0.5;
    const sortedByY = [...cells].sort((a, b) => a.bounds.y - b.bounds.y);

    const rows: GridCell[][] = [];
    let currentRow: GridCell[] = [sortedByY[0]];
    for (let i = 1; i < sortedByY.length; i++) {
      const prev = currentRow[currentRow.length - 1];
      if (sortedByY[i].bounds.y - prev.bounds.y < rowThreshold) {
        currentRow.push(sortedByY[i]);
      } else {
        rows.push(currentRow);
        currentRow = [sortedByY[i]];
      }
    }
    rows.push(currentRow);

    const PI_FRACTION = 1 - CONFIG.PI_OFFSET_Y_RATIO; // 0.935
    // Denominator in the symmetric compression model
    const COMPRESSION_DENOM = 2 * PI_FRACTION - 1; // 2*0.935 - 1 = 0.87

    for (const row of rows) {
      if (row.length <= 1) continue;

      // Collect PI bottom Y values for cells that have piBounds
      const piBottomYs: number[] = row
        .map(cell => (cell.piBounds ? cell.piBounds.y + cell.piBounds.height : 0))
        .filter(y => y > 0);

      if (piBottomYs.length < 2) continue;

      const piSorted = [...piBottomYs].sort((a, b) => a - b);
      const medianPIY = piSorted[Math.floor(piSorted.length / 2)];

      for (const cell of row) {
        if (!cell.piBounds) continue;

        const actualPIY = cell.piBounds.y + cell.piBounds.height;
        // Positive delta: PI is higher (smaller Y) → card is compressed
        const delta = medianPIY - actualPIY;

        if (delta > CONFIG.TOUCHED_CELL_PI_THRESHOLD) {
          const compressionPerSide = delta / COMPRESSION_DENOM;
          const touchedHeight = Math.round(standardCellHeight - 2 * compressionPerSide);
          const touchedWidth  = Math.round(touchedHeight / CONFIG.CELL_HEIGHT_RATIO * CONFIG.CELL_WIDTH_RATIO);
          const touchedY      = actualPIY - touchedHeight * PI_FRACTION;

          // Recover the column anchor that was used for this cell.
          // avgColDist = cellWidth / CELL_WIDTH_RATIO; colX = cellX + avgColDist * PI_OFFSET_X_RATIO
          const origAvgColDist = cell.bounds.width / CONFIG.CELL_WIDTH_RATIO;
          const origColX      = cell.bounds.x + origAvgColDist * CONFIG.PI_OFFSET_X_RATIO;

          logger.info({
            pi: cell.powerRating,
            delta,
            compressionPerSide: compressionPerSide.toFixed(1),
            oldHeight: standardCellHeight,
            touchedHeight,
            oldY: cell.bounds.y.toFixed(1),
            touchedY: touchedY.toFixed(1)
          }, "Detected touched cell — correcting bounds");

          // X anchor (left edge) stays the same; only height/width/y change.
          cell.bounds = {
            x: cell.bounds.x,
            y: touchedY,
            width: touchedWidth,
            height: touchedHeight
          };

          // Column-pollution correction: a touched card is physically narrower, so
          // its PI text (same center, less width) starts a few pixels further right.
          // When that cell happened to be the cluster max it pulled the column anchor
          // rightward, mis-positioning every other cell in that column.
          // Fix: if the touched cell's PI x ≈ origColX (it WAS the max), shift every
          // co-column non-touched cell left by the amount of the pollution.
          const touchedPIX     = cell.piBounds!.x;
          const pilledByTouched = origColX - touchedPIX; // 0 if touched cell IS the anchor

          if (pilledByTouched <= 2) {           // touched cell set (or nearly set) the anchor
            for (const other of cells) {
              if (other === cell || !other.piBounds) continue;

              // Same column?
              const otherAvgColDist = other.bounds.width / CONFIG.CELL_WIDTH_RATIO;
              const otherColX       = other.bounds.x + otherAvgColDist * CONFIG.PI_OFFSET_X_RATIO;
              if (Math.abs(otherColX - origColX) > 2) continue;

              // How far is this cell's own PI left edge below the (polluted) anchor?
              const pollution = otherColX - other.piBounds.x;
              if (pollution > 0 && pollution < 10) {
                logger.info({
                  pi: other.powerRating, origColX,
                  ownPIX: other.piBounds.x, pollution
                }, "Corrected column-anchor pollution from touched cell");

                other.bounds = { ...other.bounds, x: other.bounds.x - pollution };
              }
            }
          }
        }
      }
    }
  }
}
