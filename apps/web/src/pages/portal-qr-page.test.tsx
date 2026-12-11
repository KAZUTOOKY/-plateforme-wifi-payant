import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api';
import * as qrCodes from '../portal/qr-codes';
import { PortalQrPage } from './portal-qr-page';

const adminConfiguration: api.PortalAdminConfiguration = {
  networkName: 'Réseau test',
  networkId: 'network-test',
  routerId: 'router-test',
  publicPortalUrl: 'https://wifi.example.test/portal',
  ssid: 'Cafe réseau',
  walledGardenHosts: ['wifi.example.test'],
  simulationMode: true,
  returnOrigins: ['https://wifi.example.test'],
};

const pngDataUrl = 'data:image/png;base64,cXItcG5n';

describe('administrator QR code tools', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('downloads the configured portal PNG and locally generates an explicitly confirmed Wi-Fi QR', async () => {
    vi.spyOn(api, 'getPortalAdminConfiguration').mockResolvedValue(adminConfiguration);
    const qrGenerator = vi.spyOn(qrCodes, 'createQrPngDataUrl').mockResolvedValue(pngDataUrl);
    render(<MemoryRouter><PortalQrPage /></MemoryRouter>);

    expect(await screen.findByRole('img', { name: 'QR code du portail public' })).toBeInTheDocument();
    expect(qrGenerator).toHaveBeenCalledWith('https://wifi.example.test/portal');
    let downloadLinks = screen.getAllByRole('link', { name: 'Télécharger le PNG' });
    expect(downloadLinks).toHaveLength(1);
    expect(downloadLinks[0]).toHaveAttribute('href', pngDataUrl);
    expect(downloadLinks[0]).toHaveAttribute('download', 'portail-wifi.png');

    fireEvent.change(screen.getByLabelText('Mot de passe Wi-Fi'), {
      target: { value: 'sample-password-42' },
    });
    fireEvent.click(screen.getByLabelText(/Je confirme être autorisé/i));
    fireEvent.click(screen.getByRole('button', { name: 'Générer le QR Wi-Fi' }));

    expect(await screen.findByRole('img', { name: 'QR code pour rejoindre le réseau Wi-Fi' })).toBeInTheDocument();
    expect(qrGenerator).toHaveBeenLastCalledWith(
      'WIFI:T:WPA;S:Cafe réseau;P:sample-password-42;H:false;;',
    );
    downloadLinks = screen.getAllByRole('link', { name: 'Télécharger le PNG' });
    await waitFor(() => expect(downloadLinks).toHaveLength(2));
    expect(downloadLinks[1]).toHaveAttribute('download', 'wifi-reseau.png');
    expect(screen.getByText('Vérifier le contenu encodé')).toBeInTheDocument();
    expect(screen.getByText(/Aucun mot de passe Wi-Fi n’est envoyé au serveur/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Nom du réseau (SSID)'), {
      target: { value: 'Autre réseau' },
    });
    expect(screen.queryByRole('img', { name: 'QR code pour rejoindre le réseau Wi-Fi' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Je confirme être autorisé/i)).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Générer le QR Wi-Fi' })).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/Je confirme être autorisé/i));
    fireEvent.click(screen.getByRole('button', { name: 'Générer le QR Wi-Fi' }));
    expect(await screen.findByRole('img', { name: 'QR code pour rejoindre le réseau Wi-Fi' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer le QR et la confirmation' }));
    expect(screen.getByLabelText('Mot de passe Wi-Fi')).toHaveValue('');
    expect(screen.getByLabelText(/Je confirme être autorisé/i)).not.toBeChecked();
  });

  it('does not fabricate a portal QR when no public HTTPS URL is configured', async () => {
    vi.spyOn(api, 'getPortalAdminConfiguration').mockResolvedValue({
      ...adminConfiguration,
      publicPortalUrl: null,
    });
    const qrGenerator = vi.spyOn(qrCodes, 'createQrPngDataUrl').mockResolvedValue(pngDataUrl);
    render(<MemoryRouter><PortalQrPage /></MemoryRouter>);

    expect(await screen.findByText(/Domaine public non configuré/)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'QR code du portail public' })).not.toBeInTheDocument();
    expect(qrGenerator).not.toHaveBeenCalled();
  });
});
