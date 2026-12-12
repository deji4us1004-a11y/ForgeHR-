import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API quota exceeded. Please check your quota or billing in Settings > Secrets.',
    };
  }
  if (msg.includes('400') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message: 'Invalid Gemini API key configuration in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: `Unable to generate AI insight: ${msg}`,
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, geminiConfigured: Boolean(getGeminiClient()) });
  });

  app.post('/api/insights/executive', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { filters, kpis, departmentBreakdown, topCorrelations, recentExits } = req.body ?? {};
    if (!kpis) {
      res.status(400).json({ error: 'Missing KPI payload for executive summary.' });
      return;
    }

    const prompt = `Analyze the following filtered workforce telemetry for Forge Oil and Gas (headquartered in Calgary, Alberta, Canada; snapshot reference date: 1 December 2026).

Active Filters: ${JSON.stringify(filters)}
Executive KPIs: ${JSON.stringify(kpis)}
Department Breakdown: ${JSON.stringify(departmentBreakdown)}
Top Pearson Correlations with 90-Day Historical Attrition: ${JSON.stringify(topCorrelations)}
Recent Exits (last month): ${JSON.stringify(recentExits)}

Write an executive brief for senior leadership:
1. Summarize the current workforce attrition outlook concisely using exact figures from the payload.
2. Highlight 3 key data-backed findings, explicitly distinguishing statistical association from causation.
3. Recommend 3 supportive, practical retention strategies (e.g., workload balancing, overtime management, manager coaching, career progression) tailored to oil & gas field and corporate teams.
4. Include a brief methodological note reminding readers that historical snapshot cohorts are not monthly headcount totals and that correlations do not prove causation.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a senior people-analytics advisor for Forge Oil and Gas in Calgary. Be concise, objective, and precise with numbers. Never fabricate figures not in the prompt. Distinguish association from causation.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              keyFindings: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              supportiveRecommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              methodologyCaveat: { type: Type.STRING },
            },
            required: [
              'headline',
              'executiveSummary',
              'keyFindings',
              'supportiveRecommendations',
              'methodologyCaveat',
            ],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/insights/simulator', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { profile, prediction } = req.body ?? {};
    if (!profile || !prediction) {
      res.status(400).json({ error: 'Missing profile or prediction payload.' });
      return;
    }

    const prompt = `Explain the following hypothetical employee attrition simulation for Forge Oil and Gas in clear, supportive business language for HR and operations leaders.

Hypothetical Profile: ${JSON.stringify(profile)}
Model Output: ${JSON.stringify(prediction)}

Requirements:
- Translate the 30/60/90-day probabilities and retention outlook into plain business language.
- Explain which workplace factors (such as overtime, job satisfaction, workload, manager support, promotion gap, or compensation) are contributing most to the score, framing them as statistical model associations rather than guaranteed outcomes.
- Recommend 3 supportive, constructive workplace improvements that could improve retention outlook.
- Keep the tone strictly constructive and note that this simulation is for hypothetical scenario planning only, not ranking identifiable employees or making adverse employment decisions.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a constructive HR analytics advisor. Explain ML attrition probabilities clearly in plain business English without jargon. Emphasize supportive retention actions and hypothetical educational use only.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              plainLanguageSummary: { type: Type.STRING },
              driverExplanation: { type: Type.STRING },
              supportiveActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              responsibleUseNote: { type: Type.STRING },
            },
            required: [
              'plainLanguageSummary',
              'driverExplanation',
              'supportiveActions',
              'responsibleUseNote',
            ],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Forge Workforce Intelligence server listening on port ${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
