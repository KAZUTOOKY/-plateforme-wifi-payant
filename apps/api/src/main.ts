import 'reflect-metadata';
import 'dotenv/config';
import { createApplication } from './create-application';

async function bootstrap(): Promise<void> {
  const isProduction = process.env.NODE_ENV === 'production';
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  if (!accessSecret || accessSecret.length < 32 || accessSecret.startsWith('replace-')) {
    throw new Error('JWT_ACCESS_SECRET must be set to a random value of at least 32 characters.');
  }
  if (isProduction) {
    throw new Error('Production deployment is not supported in this simulated project stage.');
  }
  if (process.env.SIMULATION_MODE !== 'true') {
    throw new Error('SIMULATION_MODE=true is required until real providers are implemented.');
  }
  if (process.env.ACCESS_LIVE_ENABLED === 'true') {
    throw new Error('Live network authorization is outside this application stage.');
  }

  const app = await createApplication();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`API listening on port ${port} (${process.env.SIMULATION_MODE === 'true' ? 'SIMULATION' : 'non-simulated'})`);
}

void bootstrap();
