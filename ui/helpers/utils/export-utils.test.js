import { exportAsFile, ExportableContentType } from './export-utils';

describe('exportAsFile', () => {
  let windowSpy;

  beforeEach(() => {
    windowSpy = jest.spyOn(window, 'window', 'get');
  });

  afterEach(() => {
    windowSpy.mockRestore();
  });

  describe('when showSaveFilePicker is supported', () => {
    it('downloads without a picker when user activation may have expired', async () => {
      const showSaveFilePicker = mockShowSaveFilePicker();
      windowSpy.mockImplementation(() => ({
        showSaveFilePicker,
        Blob: global.Blob,
      }));
      const click = jest
        .spyOn(global.HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      const append = jest.spyOn(document.body, 'appendChild');

      try {
        await exportAsFile(
          'backup.json',
          '{"encryptedVault":"ciphertext"}',
          ExportableContentType.JSON,
          { useFilePicker: false },
        );

        expect(showSaveFilePicker).not.toHaveBeenCalled();
        expect(click).toHaveBeenCalledTimes(1);
        const anchor = append.mock.calls[0][0];
        expect(anchor.download).toBe('backup.json');
        expect(anchor.href).toBe(
          `data:application/json;Base64,${Buffer.from(
            '{"encryptedVault":"ciphertext"}',
          ).toString('base64')}`,
        );
        expect(document.body.contains(anchor)).toBe(false);
      } finally {
        click.mockRestore();
        append.mockRestore();
      }
    });

    it('uses .json file extension when content type is JSON', async () => {
      const showSaveFilePicker = mockShowSaveFilePicker();
      const filename = 'test.json';
      const data = '{file: "content"}';
      windowSpy.mockImplementation(() => ({
        showSaveFilePicker,
        Blob: global.Blob,
      }));

      await exportAsFile(filename, data, ExportableContentType.JSON);

      expect(showSaveFilePicker).toHaveBeenCalledWith({
        suggestedName: filename,
        types: [
          {
            description: filename,
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
    });

    it('uses .txt file extension when content type is TXT', async () => {
      const showSaveFilePicker = mockShowSaveFilePicker();
      const filename = 'test.txt';
      const data = 'file content';

      windowSpy.mockImplementation(() => ({
        showSaveFilePicker,
        Blob: global.Blob,
      }));

      await exportAsFile(filename, data, ExportableContentType.TXT);

      expect(showSaveFilePicker).toHaveBeenCalledWith({
        suggestedName: filename,
        types: [
          {
            description: filename,
            accept: { 'text/plain': ['.txt'] },
          },
        ],
      });
    });
  });
});

function mockShowSaveFilePicker() {
  return jest.fn().mockResolvedValueOnce({
    createWritable: jest
      .fn()
      .mockResolvedValueOnce({ write: jest.fn(), close: jest.fn() }),
  });
}
