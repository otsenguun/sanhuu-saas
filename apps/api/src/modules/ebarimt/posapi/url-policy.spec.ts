import { isPosApiUrlAllowed } from './url-policy';

describe('isPosApiUrlAllowed', () => {
  const OLD_ENV = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = OLD_ENV;
  });

  it('тохируулаагүй үед: dev-д бүгдийг, production-д юуг ч зөвшөөрөхгүй', () => {
    process.env.NODE_ENV = 'development';
    expect(isPosApiUrlAllowed('http://10.0.0.5:7080', undefined)).toBe(true);
    process.env.NODE_ENV = 'production';
    expect(isPosApiUrlAllowed('http://localhost:7080', undefined)).toBe(false);
    expect(isPosApiUrlAllowed('http://localhost:7080', '  ')).toBe(false);
  });

  it('host:port яг таарах ёстой, port-гүй дүрэм дурын port', () => {
    const rules = 'localhost:7080, posapi.internal';
    expect(isPosApiUrlAllowed('http://localhost:7080', rules)).toBe(true);
    expect(isPosApiUrlAllowed('http://localhost:5432', rules)).toBe(false);
    expect(isPosApiUrlAllowed('http://LOCALHOST:7080/x', rules)).toBe(true);
    expect(isPosApiUrlAllowed('https://posapi.internal:9443', rules)).toBe(true);
    expect(isPosApiUrlAllowed('http://169.254.169.254/latest', rules)).toBe(false);
  });

  it('port-гүй URL-д анхдагч port ашиглана', () => {
    expect(isPosApiUrlAllowed('https://pos.example.mn', 'pos.example.mn:443')).toBe(true);
    expect(isPosApiUrlAllowed('http://pos.example.mn', 'pos.example.mn:443')).toBe(false);
  });

  it('*.domain зөвхөн дэд host-ууд, `*` бүгд', () => {
    expect(isPosApiUrlAllowed('http://a.posapi.mn:7080', '*.posapi.mn')).toBe(true);
    expect(isPosApiUrlAllowed('http://posapi.mn:7080', '*.posapi.mn')).toBe(false);
    expect(isPosApiUrlAllowed('http://evilposapi.mn', '*.posapi.mn')).toBe(false);
    expect(isPosApiUrlAllowed('http://anything:1', '*')).toBe(true);
  });

  it('http/https биш, нэвтрэх мэдээлэлтэй эсвэл буруу URL-ийг татгалзана', () => {
    expect(isPosApiUrlAllowed('file:///etc/passwd', '*')).toBe(false);
    expect(isPosApiUrlAllowed('http://user:pw@localhost:7080', '*')).toBe(false);
    expect(isPosApiUrlAllowed('not a url', '*')).toBe(false);
  });

  it('IPv6', () => {
    expect(isPosApiUrlAllowed('http://[::1]:7080', '[::1]:7080')).toBe(true);
    expect(isPosApiUrlAllowed('http://[::1]:8080', '[::1]:7080')).toBe(false);
  });
});
