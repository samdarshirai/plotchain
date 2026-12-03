import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CreateAssociateRequest } from './models/create-associate-request.model';
import { CreateAssociateResponse } from './models/create-associate-response.model';
import { AssociateSummary } from './models/associate-summary.model';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private http = inject(HttpClient);

  // Profile photo for an associate (the photo slot on the Add Associate Congratulations card).
  uploadAssociatePhoto(associateId: string, file: File): Observable<void> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<void>(`/api/admin/associates/${associateId}/photo`, form);
  }

  createAssociate(request: CreateAssociateRequest): Observable<CreateAssociateResponse> {
    return this.http.post<CreateAssociateResponse>('/api/associates', request);
  }

  listAssociates(): Observable<AssociateSummary[]> {
    return this.http.get<AssociateSummary[]>('/api/associates');
  }
}
