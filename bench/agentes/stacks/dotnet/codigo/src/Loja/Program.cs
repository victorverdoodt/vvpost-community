using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loja;

// O servidor HTTP da Loja: lê o corpo, chama App.Handle() e escreve a resposta (PORT, padrão 3000).
var porta = Environment.GetEnvironmentVariable("PORT") ?? "3000";
var app = new App();
var ouvinte = new HttpListener();
ouvinte.Prefixes.Add($"http://127.0.0.1:{porta}/");
ouvinte.Start();
Console.WriteLine($"loja-api em http://localhost:{porta}");

while (true)
{
    var ctx = await ouvinte.GetContextAsync();
    _ = Task.Run(async () =>
    {
        Resposta r;
        using (var leitor = new StreamReader(ctx.Request.InputStream, Encoding.UTF8))
        {
            var texto = await leitor.ReadToEndAsync();
            try
            {
                var corpo = string.IsNullOrEmpty(texto) ? null : JsonNode.Parse(texto);
                r = app.Handle(ctx.Request.HttpMethod, ctx.Request.RawUrl ?? "/", corpo);
            }
            catch (JsonException)
            {
                r = new Resposta(400, new ErroApi(400, "JSON_INVALIDO", "Corpo não é JSON").Corpo());
            }
        }
        var dados = Encoding.UTF8.GetBytes(r.Body?.ToJsonString() ?? "null");
        ctx.Response.StatusCode = r.Status;
        ctx.Response.ContentType = "application/json";
        ctx.Response.ContentLength64 = dados.Length;
        await ctx.Response.OutputStream.WriteAsync(dados);
        ctx.Response.Close();
    });
}
