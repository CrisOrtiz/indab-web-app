import { TestBed } from '@angular/core/testing';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import { ChartAiService, type ChartAiRequest } from './chart-ai.service';

describe('ChartAiService', () => {
  it('calls the chartAsk function', async () => {
    const call = vi.fn().mockResolvedValue({ text: 'x', provider: 'p', remaining: 1, limit: 20 });
    TestBed.configureTestingModule({
      providers: [{ provide: CLOUD_FUNCTIONS, useValue: { call } }],
    });
    const request = { action: 'explain', symbol: 'XAUUSD' } as ChartAiRequest;
    expect((await TestBed.inject(ChartAiService).ask(request)).text).toBe('x');
    expect(call).toHaveBeenCalledWith('chartAsk', request);
  });
});
